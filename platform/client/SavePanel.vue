<script setup lang="ts">
import Button from "primevue/button";
import Message from "primevue/message";
import { computed, defineAsyncComponent, onMounted, ref } from "vue";
import type { ConsoleSlot } from "../src/domain/console-slots.ts";
import type { EditorBatch } from "../src/editors/service.ts";
import type { Game } from "../src/library/catalog.ts";
import { type DisplayText, message } from "../src/shared/messages.ts";
import type { Profile, Revision } from "../src/storage/revisions.ts";
import { api, errorText } from "./api.ts";
import HistoryPanel from "./HistoryPanel.vue";
import { formatDate, t, translate } from "./i18n.ts";
import PlayerPanel from "./PlayerPanel.vue";
import { runtimeIdentity } from "./runtime/identity.ts";
import { uploadProgress } from "./runtime/progress-sync.ts";

const EditorPanel = defineAsyncComponent(() => import("./EditorPanel.vue"));

const props = defineProps<{ game: Game; profile: Profile }>();
const emit = defineEmits<{ back: []; recovered: [profile: Profile]; changed: [] }>();
const revisions = ref<Revision[]>([]);
const slots = ref<ConsoleSlot[] | null>(null);
const head = ref(props.profile.headId);
const files = ref<File[]>([]);
const input = ref<HTMLInputElement | null>(null);
const operations = ref(0);
const busy = computed(() => operations.value > 0);
let refreshSequence = 0;
const historyBusy = ref(false);
const error = ref<DisplayText>("");
const notice = ref<DisplayText>("");
const editorDirty = ref(false);
const player = ref<InstanceType<typeof PlayerPanel> | null>(null);
const cloudEditLocked = computed(
  () =>
    Boolean(player.value?.stopping) ||
    (props.game.system !== "dos" &&
      Boolean(editorDirty.value || player.value?.pendingSync || player.value?.busy)),
);
async function refresh() {
  const sequence = ++refreshSequence;
  const [history, profiles, occupied] = await Promise.all([
    api<Revision[]>(`profiles/${props.profile.id}/revisions`),
    api<Profile[]>("profiles"),
    props.game.system === "dos" ? null : api<ConsoleSlot[]>(`profiles/${props.profile.id}/slots`),
  ]);
  if (sequence !== refreshSequence) return;
  slots.value = occupied;
  revisions.value = history;
  head.value = profiles.find((profile) => profile.id === props.profile.id)?.headId ?? null;
  emit("changed");
}
function published(revision: Revision) {
  head.value = revision.id;
  // The superseded ordinary DOS revision is already gone when the receipt arrives.
  revisions.value = [
    revision,
    ...revisions.value.filter(
      (entry) =>
        entry.id !== revision.id &&
        (props.game.system !== "dos" || entry.protected || entry.id !== revision.parentId),
    ),
  ];
  void perform(refresh);
}
async function perform(action: () => Promise<void>) {
  operations.value++;
  error.value = "";
  notice.value = "";
  try {
    await action();
  } catch (cause) {
    error.value = errorText(cause);
  } finally {
    operations.value--;
  }
}
async function refreshWorkspace() {
  // Capture first: reading server history alone cannot see a game's local writes.
  if (player.value?.active) await player.value.save();
  else await perform(refresh);
}
async function publishEdit(revisionId: string, batch: EditorBatch, syncFiles: string[]) {
  const publish = () => api<Revision>(`revisions/${revisionId}/editor`, batch);
  return player.value ? player.value.publishEdit(revisionId, syncFiles, publish) : publish();
}
async function upload() {
  if (!files.value.length || busy.value || cloudEditLocked.value) return;
  const consoleGame = props.game.system !== "dos";
  const baseRevision = head.value;
  if (consoleGame && baseRevision && !window.confirm(t("saves.replaceResume"))) return;
  await perform(async () => {
    const body = new FormData();
    body.append(
      "metadata",
      JSON.stringify({
        kind: "game-save",
        releaseId: props.game.id,
        baseRevision,
        slot: consoleGame ? null : undefined,
      }),
    );
    for (const file of files.value) body.append("file", file, file.name);
    await uploadProgress(props.profile.id, body);
    files.value = [];
    if (input.value) input.value.value = "";
    await refresh();
    notice.value = message("saves.uploaded");
  });
}
async function restore(revision: Revision) {
  if (busy.value || cloudEditLocked.value) return;
  if (
    props.game.system !== "dos" &&
    head.value &&
    !window.confirm(t("saves.restoreHistory", { date: formatDate(revision.createdAt) }))
  )
    return;
  await perform(async () => {
    await api(`profiles/${props.profile.id}/restore`, {
      baseRevision: head.value,
      revisionId: revision.id,
      runtime: runtimeIdentity(props.game.system),
    });
    await refresh();
    notice.value = message("saves.restored");
  });
}
function selectFiles(event: Event) {
  files.value = [...((event.target as HTMLInputElement).files ?? [])];
}
async function leave() {
  if (busy.value || historyBusy.value || player.value?.busy) return false;
  if (editorDirty.value) {
    error.value = message("saves.dirty");
    return false;
  }
  return player.value ? player.value.leave() : true;
}
async function back() {
  if (await leave()) emit("back");
}
defineExpose({ leave });
onMounted(() => perform(refresh));
</script>

<template>
  <section :aria-label="t('saves.workspace')">
    <div class="toolbar page-tools">
      <Button
        :label="t('library.back')"
        variant="text"
        :disabled="busy || historyBusy || editorDirty"
        @click="back"
      />
      <h1>{{ game.title }} <span class="playthrough-name">· {{ profile.name }}</span></h1>
      <Button
        :label="player?.active ? t('saves.synchronize') : t('saves.refresh')"
        :title="player?.active ? t('saves.synchronizeHelp') : undefined"
        variant="text"
        :loading="busy || player?.busy"
        :disabled="
          Boolean(
            player?.active &&
              (!player.ready ||
                player.pendingSync ||
                player.conflict ||
                (game.system !== 'dos' && editorDirty)),
          )
        "
        @click="refreshWorkspace"
      />
    </div>
    <Message v-if="error" severity="error" role="alert">{{ translate(error) }}</Message>
    <Message v-if="notice" severity="success" role="status">{{ translate(notice) }}</Message>
    <PlayerPanel
      ref="player"
      :game="game"
      :profile-id="profile.id"
      :slots="slots"
      :editor-dirty="editorDirty"
      :workspace-busy="busy || historyBusy"
      :base-revision="head"
      :revision="revisions.find((revision) => revision.id === head) ?? null"
      @saved="published"
      @refresh="perform(refresh)"
      @recovered="emit('recovered', $event)"
    />
    <EditorPanel
      v-if="game.editor && head"
      :revision-id="head"
      :workspace-busy="busy || Boolean(player?.busy)"
      :capture-required="Boolean(player?.captureRequired)"
      :publish="publishEdit"
      @dirty="editorDirty = $event"
      @saved="published"
    />
    <div class="save-management">
      <section class="profile-panel">
        <h3>{{ t("saves.import") }}</h3>
        <p class="muted">
          {{ t(game.system === "dos" ? "saves.dosImportHelp" : "saves.consoleImportHelp") }}
        </p>
        <form class="toolbar" @submit.prevent="upload">
          <input
            ref="input"
            type="file"
            :multiple="game.system === 'dos'"
            :aria-label="t('saves.files')"
            :disabled="busy || cloudEditLocked"
            @change="selectFiles"
          >
          <Button
            type="submit"
            :label="t('saves.upload')"
            size="small"
            :loading="busy"
            :disabled="busy || !files.length || cloudEditLocked"
          />
        </form>
      </section>
      <HistoryPanel
        :dos="game.system === 'dos'"
        :profile-id="profile.id"
        :revisions="revisions"
        :head="head"
        :disabled="busy || cloudEditLocked"
        @restore="restore"
        @changed="perform(refresh)"
        @busy="historyBusy = $event"
      />
    </div>
  </section>
</template>

<style scoped>
.playthrough-name {
  font-size: 0.8em;
  font-weight: 500;
  line-height: 1.3;
  color: var(--muted);
}
.save-management {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  align-items: start;
  margin-top: 16px;
}
.save-management > .profile-panel {
  min-width: 0;
  margin-top: 0;
}
@media (min-width: 960px) {
  .save-management {
    grid-template-columns: minmax(17rem, 1fr) minmax(0, 2fr);
  }
}
</style>
