<script setup lang="ts">
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import Message from "primevue/message";
import { ref } from "vue";
import { type DisplayText, message } from "../src/shared/messages.ts";
import { ApiError, api, errorText } from "./api.ts";
import { t, translate } from "./i18n.ts";

defineProps<{ disabled: boolean }>();
interface Account {
  id: string;
  email: string;
  name: string;
  administrator: boolean;
  fixed: boolean;
}
const visible = ref(false);
const creating = ref(false);
const busy = ref(false);
const email = ref("");
const name = ref("");
const password = ref("");
const selected = ref<Account>();
const error = ref<DisplayText>("");
const notice = ref<DisplayText>("");

function reset(create = false) {
  creating.value = create;
  name.value = "";
  password.value = "";
  selected.value = undefined;
  notice.value = "";
  error.value = "";
}
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  notice.value = "";
  error.value = "";
  try {
    await action();
  } catch (cause) {
    error.value =
      cause instanceof ApiError && cause.message === "account_exists"
        ? message("accounts.exists")
        : cause instanceof ApiError && cause.message === "account_not_found"
          ? message("accounts.missing")
          : errorText(cause);
  } finally {
    busy.value = false;
  }
}
async function submit() {
  await run(async () => {
    selected.value = undefined;
    if (creating.value) {
      await api("admin/accounts", {
        email: email.value,
        name: name.value,
        password: password.value,
      });
      reset();
      notice.value = message("accounts.created");
    }
    selected.value = await api<Account>("admin/accounts/lookup", { email: email.value });
  });
}
async function changeRole() {
  const account = selected.value;
  if (!account || account.fixed) return;
  const administrator = !account.administrator;
  if (
    !window.confirm(
      t(administrator ? "accounts.confirmGrant" : "accounts.confirmRevoke", {
        email: account.email,
      }),
    )
  )
    return;
  await run(async () => {
    const result = await api<{ administrator: boolean }>("admin/accounts/role", {
      id: account.id,
      administrator,
    });
    selected.value = { ...account, administrator: result.administrator };
    notice.value = message("accounts.updated");
  });
}
</script>

<template>
  <Button
    :label="t('accounts.title')"
    severity="secondary"
    :disabled="disabled"
    @click="
      email = '';
      reset();
      visible = true;
    "
  />
  <Dialog
    v-model:visible="visible"
    modal
    :header="t('accounts.title')"
    :closable="!busy"
    :close-on-escape="!busy"
    @hide="reset()"
  >
    <form class="account-form" @submit.prevent="submit">
      <label
        >{{ t("account.email")
        }}<input
          v-model.trim="email"
          type="email"
          required
          maxlength="254"
          :disabled="busy"
          @input="
            selected = undefined;
            error = '';
            notice = '';
          "
        ></label
      >
      <template v-if="creating">
        <label
          >{{ t("account.name")
          }}<input v-model.trim="name" required maxlength="80" :disabled="busy"></label
        >
        <label
          >{{ t("account.password")
          }}<input
            v-model="password"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            maxlength="128"
            :disabled="busy"
          ></label
        >
      </template>
      <div class="toolbar">
        <Button
          type="submit"
          :loading="busy"
          :label="t(creating ? 'accounts.create' : 'accounts.find')"
        />
        <Button
          variant="text"
          :disabled="busy"
          :label="t(creating ? 'accounts.find' : 'accounts.create')"
          @click="reset(!creating)"
        />
      </div>
    </form>
    <section v-if="selected" class="account-result" :aria-label="t('accounts.role')">
      <strong>{{ selected.name }}</strong>
      · {{ selected.email }}
      <p>{{ t(selected.administrator ? "accounts.administrator" : "accounts.player") }}</p>
      <p v-if="selected.fixed" class="muted">{{ t("accounts.fixed") }}</p>
      <Button
        v-else
        severity="secondary"
        :disabled="busy"
        :label="t(selected.administrator ? 'accounts.revoke' : 'accounts.grant')"
        @click="changeRole"
      />
    </section>
    <Message v-if="notice" role="status" severity="success">{{ translate(notice) }}</Message>
    <Message v-if="error" role="alert" severity="error">{{ translate(error) }}</Message>
  </Dialog>
</template>

<style scoped>
.account-result {
  margin-block: 1rem;
}
</style>
