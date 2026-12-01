<script setup lang="ts">
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import { computed, ref, watch } from "vue";
import {
  type ConsoleSlot,
  type CustomSlotEdit,
  customSlots,
  numberedSlots,
  type SlotTarget,
  type SlotWrite,
} from "../src/domain/console-slots.ts";
import { formatDate, t } from "./i18n.ts";

const props = defineProps<{
  slots: ConsoleSlot[] | null;
  active: boolean;
  ready: boolean;
  head: string | null;
  capture: (target: SlotWrite) => Promise<boolean>;
  disabled: boolean;
  edit: (target: SlotTarget, edit: CustomSlotEdit) => Promise<boolean>;
}>();
const emit = defineEmits<{ restore: [slot: ConsoleSlot] }>();
const number = ref<number | null>(1);
const selected = computed(() => props.slots?.find((slot) => slot.number === number.value));
const named = computed(() => props.slots?.filter((slot) => slot.number > numberedSlots) ?? []);
const lock = computed(() => props.disabled || !props.slots);
const dialog = ref<{
  mode: "copy" | "rename";
  target: SlotTarget;
  selectedId: string | null;
  resumeId: string | null;
} | null>(null);
const source = ref<"selected" | "resume" | "live">("selected");
const sources = computed(() => {
  const draft = dialog.value;
  if (draft?.mode !== "copy") return [];
  const choices: ("selected" | "resume" | "live")[] = [];
  if (draft.selectedId) choices.push("selected");
  if (draft.resumeId && draft.resumeId !== draft.selectedId) choices.push("resume");
  if (props.ready) choices.push("live");
  return choices;
});
watch(
  () => props.slots,
  () => {
    if (number.value !== null && number.value > numberedSlots && !selected.value)
      number.value = null;
  },
);
const name = ref("");
const label = (n: number) => t("slots.number", { number: n });
function save() {
  if (!lock.value && props.ready && number.value !== null)
    void props.capture({ number: number.value, expectedToken: selected.value?.token ?? null });
}
function begin(mode: "copy" | "rename") {
  const slot = selected.value;
  if (lock.value || (mode === "rename" && !slot?.name)) return;
  const dest =
    mode === "rename"
      ? slot?.number
      : Array.from({ length: customSlots }, (_, i) => numberedSlots + i + 1).find(
          (n) => !named.value.some((slot) => slot.number === n),
        );
  if (!dest) return;
  name.value = mode === "rename" ? (slot?.name ?? "") : "";
  const selectedId = slot?.revisionId ?? null;
  dialog.value = {
    mode,
    selectedId,
    resumeId: props.head,
    target: { number: dest, expectedToken: mode === "rename" ? (slot?.token ?? null) : null },
  };
  source.value = selectedId ? "selected" : props.ready ? "live" : "resume";
}
async function submit() {
  const draft = dialog.value;
  if (!draft || lock.value || !name.value.trim()) return;
  const title = name.value.trim();
  let saved = false;
  if (draft.mode === "rename")
    saved = await props.edit(draft.target, { action: "rename", name: title });
  else if (source.value === "live") saved = await props.capture({ ...draft.target, name: title });
  else {
    const revisionId = source.value === "resume" ? draft.resumeId : draft.selectedId;
    if (revisionId)
      saved = await props.edit(draft.target, {
        action: "copy",
        revisionId,
        name: title,
      });
  }
  if (saved) number.value = draft.target.number;
  dialog.value = null;
}
async function remove() {
  const slot = selected.value;
  if (!slot?.name || lock.value || !window.confirm(t("slots.deleteConfirm", { name: slot.name })))
    return;
  if (await props.edit({ number: slot.number, expectedToken: slot.token }, { action: "delete" }))
    number.value = 1;
}
</script>

<template>
  <div class="slot-bar toolbar">
    <label
      >{{ t("slots.label") }}
      <select v-model.number="number" :aria-label="t('slots.label')" :disabled="lock">
        <option v-if="number === null" :value="null" disabled>{{ t("slots.choose") }}</option>
        <optgroup :label="t('slots.numbered')">
          <option v-for="n in numberedSlots" :key="n" :value="n">
            {{ label(n) }} ·
            {{ slots?.some((s) => s.number === n) ? t("slots.saved") : t("slots.empty") }}
          </option>
        </optgroup>
        <optgroup v-if="named.length" :label="t('slots.custom')">
          <option v-for="slot in named" :key="slot.number" :value="slot.number">
            {{ slot.name }}
          </option>
        </optgroup>
      </select>
    </label>
    <Button
      v-if="active"
      :label="t('player.save')"
      size="small"
      :disabled="lock || !ready || number === null"
      @click="save"
    />
    <Button
      :label="t('slots.load')"
      size="small"
      severity="secondary"
      :disabled="lock || !selected"
      @click="selected && emit('restore', selected)"
    />
    <Button
      :label="t('slots.copy')"
      size="small"
      severity="secondary"
      :disabled="lock || (!ready && !head && !selected) || named.length >= customSlots"
      @click="begin('copy')"
    />
    <Button
      v-if="selected?.name"
      :label="t('slots.rename')"
      size="small"
      variant="text"
      :disabled="lock"
      @click="begin('rename')"
    />
    <Button
      v-if="selected?.name"
      :label="t('slots.delete')"
      size="small"
      variant="text"
      severity="danger"
      :disabled="lock"
      @click="remove"
    />
    <small class="muted"
      >{{ t("slots.count", { used: named.length, max: customSlots })
      }}<template v-if="selected"> · {{ formatDate(selected.savedAt) }}</template></small
    >
  </div>
  <Dialog
    :visible="Boolean(dialog)"
    :header="t(dialog?.mode === 'rename' ? 'slots.rename' : 'slots.copy')"
    modal
    :closable="!disabled"
    :close-on-escape="!disabled"
    @update:visible="dialog = null"
  >
    <form class="toolbar" @submit.prevent="submit">
      <label v-if="sources.length > 1">
        {{ t("slots.source") }}
        <select v-model="source" :disabled="lock">
          <option v-for="choice in sources" :key="choice" :value="choice">
            {{
              t(
                choice === "selected"
                  ? "slots.selection"
                  : choice === "resume"
                    ? "slots.resume"
                    : "slots.live",
              )
            }}
          </option>
        </select>
      </label>
      <label
        >{{ t("slots.name") }}
        <input v-model="name" maxlength="60" required :disabled="lock"></label
      >
      <Button
        type="submit"
        :label="t('slots.confirm')"
        size="small"
        :disabled="lock || !name.trim()"
      />
    </form>
  </Dialog>
</template>

<style scoped>
.slot-bar {
  margin-top: 10px;
  gap: 6px;
}
.slot-bar label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.slot-bar select {
  max-width: min(18rem, 65vw);
}
</style>
