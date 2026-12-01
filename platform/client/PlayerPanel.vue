<script setup lang="ts">
import Button from "primevue/button";
import Message from "primevue/message";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from "vue";
import type {
  ConsoleSlot,
  CustomSlotEdit,
  SlotTarget,
  SlotWrite,
} from "../src/domain/console-slots.ts";
import type { Game } from "../src/library/catalog.ts";
import { type DisplayText, displayMessage, MessageError, message } from "../src/shared/messages.ts";
import type { Profile, Revision } from "../src/storage/revisions.ts";
import { ApiError, api, errorText } from "./api.ts";
import ConsoleSaveSlots from "./ConsoleSaveSlots.vue";
import { formatDate, i18n, t, translate } from "./i18n.ts";
import type { NesCheats } from "./nes-cheats/runtime.ts";
import PlayerControls from "./PlayerControls.vue";
import { runtimeIdentity } from "./runtime/identity.ts";
import { prepareLiveEdit } from "./runtime/live-edit.ts";
import { assertCompatible, downloadProgress, downloadVerified } from "./runtime/progress.ts";
import { createProgressRecovery } from "./runtime/progress-recovery.ts";
import { nativeProgressChanged, publishProgress } from "./runtime/progress-sync.ts";
import { prepareSnapshotEdit } from "./runtime/snapshot-edit.ts";
import { SnapshotEditSession } from "./runtime/snapshot-edit-session.ts";
import type { TouchInput } from "./runtime/touch-input.ts";
import type { RuntimeControls, RuntimeHandle, RuntimeWindow } from "./runtime/types.ts";
import TouchDeck from "./TouchDeck.vue";

const NesCheatPanel = defineAsyncComponent(() => import("./nes-cheats/NesCheatPanel.vue"));

const props = defineProps<{
  game: Game;
  profileId: string;
  slots: ConsoleSlot[] | null;
  baseRevision: string | null;
  revision: Revision | null;
  editorDirty: boolean;
  workspaceBusy: boolean;
}>();
const emit = defineEmits<{
  saved: [revision: Revision];
  refresh: [];
  recovered: [profile: Profile];
}>();
const frame = ref<HTMLIFrameElement | null>(null);
const active = ref(false);
const ready = ref(false);
const touch = shallowRef<TouchInput | null>(null);
const nesCheats = shallowRef<NesCheats | null>(null);
const controls = shallowRef<RuntimeControls | null>(null);
const busy = ref(false);
const stopping = ref(false);
const paused = ref(false);
const relativeMouse = ref(false);
const integerPixels = ref(true);
const error = ref<DisplayText>("");
const notice = ref<DisplayText>("");
const synchronizedAt = ref<number | null>(null);
const conflict = ref(false);
let recoverProgress: ReturnType<typeof createProgressRecovery> | null = null;
let automaticSync: ReturnType<typeof setInterval> | undefined;
let handle: RuntimeHandle | null = null;
let base: string | null = null;
let runningRevision: Revision | null = null;
let changedHead: string | null | undefined;
const pendingEdit = shallowRef<{
  revision: Revision;
  apply: (revision: Revision) => Promise<void>;
  resume: boolean;
} | null>(null);
const pendingSync = computed(() => pendingEdit.value !== null);
const snapshotSession = reactive(new SnapshotEditSession());
const captureRequired = computed(
  () =>
    active.value &&
    props.game.system !== "dos" &&
    (!ready.value ||
      !paused.value ||
      !snapshotSession.matches(base) ||
      !snapshotSession.matches(props.baseRevision)),
);
let generation = 0;
let launchRequest: AbortController | null = null;
function runtimeErrorText(cause: unknown) {
  // Expected runtime errors cross frame boundaries as language-neutral descriptors.
  return cause instanceof ApiError
    ? errorText(cause)
    : (displayMessage(cause) ?? message("player.failed"));
}
function markConflict(reason = message("player.conflict")) {
  snapshotSession.invalidate();
  handle?.pause();
  paused.value = true;
  conflict.value = true;
  error.value = reason;
}
async function perform(action: () => Promise<void>) {
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    await action();
    return true;
  } catch (cause) {
    if (
      cause instanceof ApiError &&
      cause.status === 409 &&
      cause.message !== "slot_changed" &&
      handle
    )
      markConflict();
    else {
      error.value = runtimeErrorText(cause);
      if (cause instanceof ApiError && cause.status === 409) emit("refresh");
    }
    return false;
  } finally {
    busy.value = false;
  }
}
async function boot() {
  if (!active.value) return;
  const ticket = ++generation;
  launchRequest?.abort();
  const request = new AbortController();
  launchRequest = request;
  const initialFocus = document.activeElement;
  snapshotSession.invalidate();
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    base = props.baseRevision;
    runningRevision = props.revision;
    if (base !== (props.revision?.id ?? null))
      throw new MessageError(message("player.refreshRequired"));
    if (props.revision)
      assertCompatible(props.game, props.revision, runtimeIdentity(props.game.system));
    const gameBytes = await downloadVerified(
      `/api/games/${props.game.id}/asset`,
      props.game,
      request.signal,
    );
    const progress = props.revision ? await downloadProgress(props.revision, request.signal) : null;
    if (ticket !== generation) return;
    const host = frame.value?.contentWindow as RuntimeWindow | null;
    if (!host?.retroRuntime) throw new MessageError(message("player.notReady"));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const started = await Promise.race([
        host.retroRuntime.start({
          locale: i18n.global.locale.value,
          game: props.game,
          profileId: props.profileId,
          gameBytes,
          progress,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new MessageError(message("player.startTimeout"))),
            60_000,
          );
        }),
      ]);
      if (ticket !== generation) {
        await started.stop();
        return;
      }
      handle = started;
      nesCheats.value = started.nesCheats ?? null;
      touch.value = started.touch ?? null;
      controls.value = started.controls ?? null;
      ready.value = true;
      // Loading can finish after the user has focused another control; respect that choice.
      if (document.activeElement === initialFocus) started.focus?.();
    } finally {
      clearTimeout(timer);
    }
  } catch (cause) {
    if (ticket === generation) {
      error.value = runtimeErrorText(cause);
      // The frame owns the workers and audio even before start returns a handle.
      if (!handle) active.value = false;
    }
  } finally {
    if (ticket === generation) {
      launchRequest = null;
      busy.value = false;
    }
  }
}
async function stop() {
  generation++;
  launchRequest?.abort();
  launchRequest = null;
  snapshotSession.invalidate();
  const current = handle;
  handle = null;
  nesCheats.value = null;
  touch.value = null;
  controls.value = null;
  recoverProgress = null;
  conflict.value = false;
  pendingEdit.value = null;
  ready.value = false;
  try {
    if (current) await current.stop();
  } finally {
    active.value = false;
    paused.value = false;
    relativeMouse.value = false;
    integerPixels.value = true;
  }
}
async function save(
  mode: "manual" | "automatic" | "backup" = "manual",
  keepPaused = false,
  target?: SlotWrite,
) {
  const automatic = mode === "automatic";
  const current = handle;
  if (!current || !ready.value || busy.value || pendingSync.value || conflict.value) return false;
  return perform(async () => {
    const resume = !paused.value && !keepPaused;
    const captureTicket = current.snapshot ? snapshotSession.beginCapture() : null;
    function resumeCapturedGame() {
      if (resume && (changedHead === undefined || changedHead === base)) {
        snapshotSession.invalidate();
        current?.resume();
        paused.value = false;
      }
    }
    try {
      if (automatic && current.readNativeFiles) {
        const observed = { kind: "filesystem" as const, files: await current.readNativeFiles() };
        if (!(await nativeProgressChanged(observed, runningRevision))) return;
      }
      // The running observation can span game writes. Only this paused, owned
      // collection may be published, and its complete native group is rechecked.
      paused.value = true;
      const progress = await current.capture();
      if (automatic) resumeCapturedGame();
      if (progress && (!automatic || (await nativeProgressChanged(progress, runningRevision)))) {
        const revision = await publishProgress(
          props.profileId,
          props.game.id,
          base,
          progress,
          mode === "backup",
          props.game.system === "dos" ? undefined : (target ?? null),
        );
        base = revision.id;
        runningRevision = revision;
        if (
          captureTicket !== null &&
          progress.kind === "snapshot" &&
          !resume &&
          (changedHead === undefined || changedHead === base)
        )
          snapshotSession.acceptCapture(captureTicket, revision.id);
        emit("saved", revision);
        synchronizedAt.value = Date.now();
        notice.value = message(
          mode === "backup" ? "history.backedUp" : automatic ? "player.autosaved" : "player.saved",
        );
      } else if (!automatic) notice.value = message("player.unchanged");
      if (!automatic) resumeCapturedGame();
    } catch (cause) {
      // Background upload/retries never recapture or rebase. Preserve even the
      // newer local play made during upload if publication fails or is uncertain.
      current.pause();
      paused.value = true;
      throw cause;
    }
  });
}
const slotsLocked = computed(
  () =>
    busy.value ||
    stopping.value ||
    props.workspaceBusy ||
    props.editorDirty ||
    pendingSync.value ||
    conflict.value ||
    (active.value && !ready.value),
);
async function editSlot(target: SlotTarget, edit: CustomSlotEdit) {
  if (slotsLocked.value) return false;
  busy.value = true;
  error.value = "";
  try {
    await api(`profiles/${props.profileId}/slots`, { target, edit });
    return true;
  } catch (cause) {
    error.value = errorText(cause);
    return false;
  } finally {
    emit("refresh");
    busy.value = false;
  }
}
async function loadSlot(slot: ConsoleSlot) {
  if (
    slotsLocked.value ||
    !window.confirm(
      t("slots.restoreConfirm", { name: slot.name ?? t("slots.number", { number: slot.number }) }),
    )
  )
    return;
  const restart = active.value;
  await perform(async () => {
    if (handle) {
      handle.pause();
      paused.value = true;
      snapshotSession.invalidate();
    }
    const revision = await api<Revision>(`profiles/${props.profileId}/restore`, {
      baseRevision: restart ? base : props.baseRevision,
      revisionId: slot.revisionId,
      slot: { number: slot.number, expectedToken: slot.token },
      runtime: runtimeIdentity(props.game.system),
    });
    if (restart) await stop();
    base = revision.id;
    emit("saved", revision);
    await nextTick();
    if (restart) active.value = true;
    else notice.value = message("slots.restored");
  });
}
async function stopAndSave() {
  if (
    (busy.value && !launchRequest) ||
    stopping.value ||
    pendingSync.value ||
    conflict.value ||
    (props.game.system !== "dos" && props.editorDirty)
  )
    return false;
  if (!active.value) return true;
  // Keep cloud mutations locked across capture, publication and runtime shutdown.
  stopping.value = true;
  try {
    if (!ready.value || (await save())) return await perform(stop);
    return false;
  } finally {
    stopping.value = false;
  }
}
async function applyPendingEdit() {
  const pending = pendingEdit.value;
  const current = handle;
  if (!pending || !current) return;
  await perform(async () => {
    if (current.snapshot) snapshotSession.invalidate();
    await pending.apply(pending.revision);
    base = pending.revision.id;
    runningRevision = pending.revision;
    pendingEdit.value = null;
    notice.value = message(current.snapshot ? "player.snapshotEditApplied" : "player.editApplied");
    if (pending.resume && (changedHead === undefined || changedHead === base)) {
      current.resume();
      paused.value = false;
    }
  });
}
function editReceiptUncertain(cause: unknown) {
  if (!(cause instanceof ApiError)) return true;
  // These storage responses explicitly reject publication before the head changes.
  if (
    cause.status === 507 &&
    ["quota_exceeded", "site_quota_exceeded", "disk_space_low"].includes(cause.message)
  )
    return false;
  return cause.status === 408 || cause.status >= 500;
}
async function publishEdit(revisionId: string, files: string[], publish: () => Promise<Revision>) {
  const current = handle;
  if (!current && captureRequired.value)
    throw new ApiError("runtime_capture_required", 422, message("player.captureRequired"));
  if (!current || (!current.files && !current.snapshot)) return publish();
  if (busy.value || pendingSync.value || conflict.value)
    throw new ApiError("runtime_busy", 422, message("player.syncRequired"));
  if (revisionId !== base || !runningRevision) {
    markConflict();
    throw new ApiError("conflict", 409);
  }
  if (current.snapshot && captureRequired.value)
    throw new ApiError("runtime_capture_required", 422, message("player.captureRequired"));
  const resume = !paused.value;
  let prepared = false;
  busy.value = true;
  error.value = "";
  notice.value = "";
  current.pause();
  paused.value = true;
  try {
    const apply = current.snapshot
      ? await prepareSnapshotEdit(current.snapshot, runningRevision)
      : current.files
        ? await prepareLiveEdit(current.files, runningRevision, files)
        : undefined;
    if (!apply) throw new MessageError(message("player.syncRequired"));
    prepared = true;
    const revision = await publish();
    pendingEdit.value = { revision, apply, resume };
    // Publication has succeeded even if local writeback needs a later retry.
    await applyPendingEdit();
    return revision;
  } catch (cause) {
    if (current.snapshot && !prepared) snapshotSession.invalidate();
    // A competing DOS save may already have retired the revision we were editing.
    if (cause instanceof ApiError && (cause.status === 409 || cause.status === 404)) markConflict();
    else if (prepared && editReceiptUncertain(cause))
      markConflict(message("player.editUnconfirmed"));
    else if (resume && !current.snapshot) {
      current.resume();
      paused.value = false;
    }
    throw cause instanceof ApiError
      ? cause
      : new ApiError("runtime_edit_failed", 422, runtimeErrorText(cause));
  } finally {
    busy.value = false;
  }
}
function togglePause() {
  if (!handle) return;
  paused.value = !paused.value;
  if (paused.value) handle.pause();
  else {
    snapshotSession.invalidate();
    handle.resume();
    handle.focus?.();
  }
}
function toggleMouse() {
  if (!handle?.setMouseCapture) return;
  relativeMouse.value = !relativeMouse.value;
  handle.setMouseCapture(relativeMouse.value);
}
function togglePixels() {
  if (!handle?.setIntegerScaling) return;
  integerPixels.value = !integerPixels.value;
  handle.setIntegerScaling(integerPixels.value);
}
function reconcileHead() {
  if (changedHead === base) changedHead = undefined;
  if (handle && changedHead !== undefined) {
    snapshotSession.invalidate();
    handle.pause();
    paused.value = true;
    if (!busy.value && !pendingSync.value && !conflict.value) markConflict();
  }
}
async function recover() {
  const current = handle;
  if (!current || busy.value || pendingSync.value || props.editorDirty) return;
  await perform(async () => {
    paused.value = true;
    if (!recoverProgress) {
      const progress = await current.capture();
      if (!progress) throw new MessageError(message("player.noRecovery"));
      recoverProgress = createProgressRecovery(
        props.game.id,
        t("player.backupName", {
          game: props.game.title.slice(0, 40),
          date: formatDate(Date.now()),
        }),
        progress,
      );
    }
    const profile = await recoverProgress();
    await stop();
    emit("recovered", profile);
  });
}
async function discardLocal() {
  if (busy.value || !window.confirm(t("player.discardConfirm"))) return;
  await perform(async () => {
    await stop();
    emit("refresh");
    notice.value = message("player.cloudRetained");
  });
}
watch(
  () => props.baseRevision,
  (value) => {
    changedHead = value;
    reconcileHead();
  },
);
watch(busy, reconcileHead);
function leaving(event: BeforeUnloadEvent) {
  if (!active.value) return;
  event.preventDefault();
  event.returnValue = "";
}
onMounted(() => {
  window.addEventListener("beforeunload", leaving);
  automaticSync = setInterval(() => {
    if (
      props.game.system === "dos" &&
      ready.value &&
      !busy.value &&
      !pendingSync.value &&
      !conflict.value &&
      !error.value
    )
      void save("automatic");
  }, 30_000);
});
onBeforeUnmount(() => {
  clearInterval(automaticSync);
  window.removeEventListener("beforeunload", leaving);
  void stop();
});
defineExpose({
  save,
  active,
  ready,
  busy,
  stopping,
  pendingSync,
  conflict,
  captureRequired,
  publishEdit,
  leave: stopAndSave,
});
</script>

<template>
  <section class="profile-panel player-panel" :aria-label="t('player.window')">
    <div class="toolbar player-actions">
      <Button
        v-if="!active"
        :label="t('player.start')"
        size="small"
        :disabled="workspaceBusy || baseRevision !== (revision?.id ?? null)"
        @click="active = true"
      />
      <template v-else>
        <Button
          :label="paused ? t('player.resume') : t('player.pause')"
          size="small"
          severity="secondary"
          :disabled="
            !ready || busy || pendingSync || conflict || (game.system !== 'dos' && editorDirty)
          "
          @click="togglePause"
        />
        <Button
          v-if="game.editor && game.system !== 'dos'"
          :label="t('player.captureEdit')"
          :title="t('player.captureEditHelp')"
          size="small"
          :disabled="!ready || busy || pendingSync || conflict || editorDirty"
          @click="save('manual', true)"
        />
        <Button
          v-if="game.system === 'dos'"
          :label="t('player.save')"
          size="small"
          :disabled="!ready || pendingSync || conflict || (game.system !== 'dos' && editorDirty)"
          :loading="busy"
          @click="save()"
        />
        <Button
          v-if="game.system === 'dos'"
          :label="t('history.backupGame')"
          severity="secondary"
          size="small"
          :disabled="!ready || busy || pendingSync || conflict || stopping || workspaceBusy"
          @click="save('backup')"
        />
        <Button
          v-if="conflict"
          :label="t('player.recover')"
          :title="t('player.recoverHelp')"
          size="small"
          :disabled="busy || pendingSync || editorDirty"
          @click="recover"
        />
        <Button
          v-if="conflict || pendingSync"
          :label="t('player.discard')"
          size="small"
          severity="secondary"
          :disabled="busy"
          @click="discardLocal"
        />
        <Button
          v-if="pendingSync"
          :label="t('player.retryEdit')"
          size="small"
          :disabled="busy"
          @click="applyPendingEdit"
        />
        <Button
          v-if="game.system === 'dos'"
          :label="t('player.integerPixels')"
          :title="t('player.integerPixelsHelp')"
          size="small"
          severity="secondary"
          :aria-pressed="integerPixels"
          :disabled="!ready || busy"
          @click="togglePixels"
        />
        <Button
          v-if="game.system === 'dos'"
          :label="t('player.relativeMouse')"
          size="small"
          severity="secondary"
          :aria-pressed="relativeMouse"
          :disabled="!ready || busy"
          @click="toggleMouse"
        />
        <Button
          :label="t('player.stop')"
          :title="t('player.stopHelp')"
          size="small"
          severity="secondary"
          :disabled="
            (busy && ready) || pendingSync || conflict || (game.system !== 'dos' && editorDirty)
          "
          @click="stopAndSave"
        />
      </template>
    </div>
    <ConsoleSaveSlots
      v-if="game.system !== 'dos'"
      :slots="slots"
      :disabled="slotsLocked"
      :active="active"
      :ready="ready"
      :edit="editSlot"
      :head="baseRevision"
      :capture="(target) => save('manual', false, target)"
      @restore="loadSlot"
    />
    <Message v-if="error" severity="error" role="alert">{{ translate(error) }}</Message>
    <Message v-if="notice" severity="success" role="status">{{ translate(notice) }}</Message>
    <p v-if="active && !ready && !error" role="status">{{ t("player.starting") }}</p>
    <div class="play-layout" :class="{ playing: active }">
      <TouchDeck
        v-if="active"
        :input="touch"
        :system="game.system"
        :disabled="!ready || paused || conflict || stopping || pendingSync"
      >
        <iframe
          ref="frame"
          class="player-frame"
          src="/runtime.html"
          :title="t('player.frame')"
          allow="autoplay; gamepad; fullscreen"
          @load="boot"
        />
      </TouchDeck>
      <aside class="play-guide">
        <PlayerControls
          v-if="controls"
          :controls="controls"
          @configure="frame?.scrollIntoView({ block: 'nearest' })"
        />
        <p v-if="ready && game.system === 'dos'" class="muted">{{ t("player.dosControls") }}</p>
        <p v-if="relativeMouse" class="muted">{{ t("player.mouseHelp") }}</p>
        <p class="muted">
          {{ game.system === "dos" ? t("player.dosSyncHelp") : t("player.consoleSyncHelp") }}
        </p>
        <p v-if="synchronizedAt" class="muted">
          {{ t("player.lastSync", { time: formatDate(synchronizedAt, true) }) }}
        </p>
      </aside>
    </div>
    <NesCheatPanel
      v-if="nesCheats"
      :key="profileId + nesCheats.romSha256"
      :port="nesCheats"
      :disabled="busy || workspaceBusy || pendingSync || conflict || stopping"
    />
  </section>
</template>

<style scoped>
.player-panel {
  border-top: 2px solid var(--accent);
}
.player-actions {
  gap: 6px;
}
.player-actions [aria-pressed="true"] {
  box-shadow: inset 0 -2px var(--accent);
}
.play-layout {
  display: grid;
  gap: 12px;
  margin-top: 12px;
}
.playing .play-guide {
  min-width: 0;
  padding: 10px 12px;
  background: var(--mat);
  border-inline-start: 2px solid var(--edge);
}
.play-guide p {
  margin: 6px 0 0;
  font-size: 12px;
}
.play-guide > :first-child {
  margin-top: 0;
}
@media (min-width: 1200px) {
  .play-layout.playing {
    grid-template-columns: minmax(0, 1fr) minmax(195px, 23%);
    align-items: start;
  }
}
</style>
