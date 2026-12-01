import { access } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { SlotPublication, SlotTarget } from "../../src/domain/console-slots.ts";
import { historyPlan } from "../../src/storage/history.ts";
import { reclaimHistory } from "../../src/storage/history-reclamation.ts";
import { profileDeletionImpact } from "../../src/storage/profile-deletion.ts";
import { updateQuotas } from "../../src/storage/quota-settings.ts";
import { historyFixture } from "./history-fixture.ts";

const release = `nes-${"a".repeat(64)}`;
let f: Awaited<ReturnType<typeof historyFixture>>;
let profile: string;
const empty = (number: number): SlotTarget => ({ number, expectedToken: null });
beforeEach(async () => {
  f = await historyFixture();
  profile = (await f.repository.create("alice", release, "Game")).id;
});
afterEach(() => f.close());
function save(base: string | null, value: number, slots?: SlotPublication) {
  return f.service.publish(
    "alice",
    profile,
    base,
    { kind: "game-save", releaseId: release },
    [{ name: "save.srm", bytes: Uint8Array.of(value) }],
    "game",
    false,
    slots,
  );
}
const list = () => f.repository.slots("alice", profile);
async function at(number: number) {
  const slot = (await list()).find((item) => item.number === number);
  if (!slot) throw new Error(`Missing slot ${number}`);
  return slot;
}
it("retains ten numbered points and five independent bookmarks through overwrite and restore", async () => {
  let base: string | null = null;
  for (let n = 1; n <= 10; n++) base = (await save(base, n, { write: empty(n) })).id;
  const first = await at(1);
  for (let n = 11; n <= 15; n++)
    await f.repository.editSlot("alice", profile, empty(n), {
      action: "copy",
      revisionId: first.revisionId,
      name: `Backup ${n}`,
    });
  expect(await list()).toHaveLength(15);
  expect((await f.repository.usage("alice")).used.revisions).toBe(10);
  await expect(
    f.repository.editSlot("alice", profile, empty(16), {
      action: "copy",
      revisionId: first.revisionId,
      name: "Sixth",
    }),
  ).rejects.toMatchObject({ code: "release_mismatch" });
  const saved = await save(base, 99, { write: { number: 1, expectedToken: first.token } });
  expect((await f.service.file("alice", first.revisionId, "save.srm"))[0]).toBe(1);
  const custom = await at(11);
  const target = { number: 11, expectedToken: custom.token };
  const restored = await f.service.restore("alice", profile, saved.id, custom.revisionId, target);
  expect(restored.id).not.toBe(first.revisionId);
  expect(await f.service.file("alice", restored.id, "save.srm")).toEqual(Buffer.of(1));
  const removal = await profileDeletionImpact(f.database, "alice", profile);
  await f.repository.editSlot("alice", profile, target, { action: "rename", name: "Battle" });
  expect((await profileDeletionImpact(f.database, "alice", profile)).token).not.toBe(removal.token);
  await expect(
    f.service.restore("alice", profile, restored.id, custom.revisionId, target),
  ).rejects.toMatchObject({ code: "slot_changed" });
  const working = await save(restored.id, 30, {});
  expect((await f.repository.history("alice", profile)).some((r) => r.id === restored.id)).toBe(
    false,
  );
  expect(
    (await historyPlan(f.database, "alice", f.repository.limits, profile)).removed,
  ).toHaveLength(0);
  for (const slot of (await list()).filter((s) => s.name))
    await f.repository.editSlot(
      "alice",
      profile,
      { number: slot.number, expectedToken: slot.token },
      { action: "delete" },
    );
  expect(await list()).toHaveLength(10);
  await expect(f.repository.read("alice", first.revisionId)).rejects.toMatchObject({
    code: "not_found",
  });
  expect((await f.repository.list("alice"))[0]?.headId).toBe(working.id);
  await f.activity.run(true, () => reclaimHistory(f.database, f.directory));
  const retired = restored.manifest.artifacts[0];
  if (!retired) throw new Error("Missing restored artifact");
  await expect(access(join(f.directory, "blobs", retired.sha256))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect((await f.service.file("alice", saved.id, "save.srm"))[0]).toBe(99);
});
it("reports a changed slot when the selected revision has already been reclaimed", async () => {
  const first = await save(null, 1, { write: empty(1) });
  const target = { number: 1, expectedToken: (await at(1)).token };
  const latest = await save(first.id, 2, { write: target });
  await expect(f.repository.read("alice", first.id)).rejects.toMatchObject({ code: "not_found" });
  await expect(
    f.service.restore("alice", profile, latest.id, first.id, target),
  ).rejects.toMatchObject({ code: "slot_changed" });
  await expect(
    f.service.restore("bob", profile, latest.id, first.id, target),
  ).rejects.toMatchObject({ code: "not_found" });
  expect((await at(1)).revisionId).toBe(latest.id);
  expect((await f.repository.list("alice"))[0]?.headId).toBe(latest.id);
});

it("keeps a playable resume point when an incompatible Mega CD card is imported", async () => {
  const metadata = { releaseId: release.replace("nes-", "segacd-"), kind: "game-save" } as const;
  const cd = await f.repository.create("alice", metadata.releaseId, "Disc");
  const card = { name: "disc.srm", bytes: new Uint8Array(72 * 1024) };
  const first = await f.service.publish("alice", cd.id, null, metadata, [card], "game", false, {});
  const before = await f.repository.usage("alice");
  await expect(
    f.service.publish(
      "alice",
      cd.id,
      first.id,
      metadata,
      [{ ...card, bytes: Uint8Array.of(1) }],
      "import",
      false,
      {},
    ),
  ).rejects.toMatchObject({ displayMessage: { messageId: "runtime.megaCdSave" } });
  expect(await f.repository.usage("alice")).toEqual(before);
  expect((await f.repository.list("alice")).find((p) => p.id === cd.id)?.headId).toBe(first.id);
  expect(await f.service.file("alice", first.id, card.name)).toEqual(Buffer.from(card.bytes));
});

it("credits a replacement at quota and rejects competing, stale or foreign writes", async () => {
  const first = await save(null, 1, { write: empty(1) });
  const slot = await at(1);
  const target = { number: 1, expectedToken: slot.token };
  const other = (await f.repository.create("alice", release, "Other")).id;
  await expect(
    f.repository.editSlot("alice", other, empty(11), {
      action: "copy",
      revisionId: first.id,
      name: "Foreign",
    }),
  ).rejects.toMatchObject({ code: "not_found" });
  await expect(f.repository.slots("bob", profile)).rejects.toMatchObject({ code: "not_found" });
  await updateQuotas(f.database, 0, {
    account: { bytes: 1, revisions: 1, profiles: 2 },
    site: { bytes: 1, revisions: 1 },
  });
  const race = await Promise.allSettled([
    save(first.id, 2, { write: target }),
    save(first.id, 3, { write: target }),
  ]);
  expect(race.filter((r) => r.status === "rejected")).toMatchObject([
    { reason: { code: "conflict" } },
  ]);
  const head = (await at(1)).revisionId;
  await expect(save(head, 4, { write: target })).rejects.toMatchObject({ code: "slot_changed" });
  expect((await f.repository.usage("alice")).used.revisions).toBe(1);
  expect(await f.repository.slots("alice", other)).toEqual([]);
});
it("captures directly into a custom slot and rejects ambiguous names", async () => {
  await expect(save(null, 1, { write: empty(11) })).rejects.toMatchObject({
    code: "release_mismatch",
  });
  await expect(save(null, 1, { write: { ...empty(1), name: "Named" } })).rejects.toMatchObject({
    code: "release_mismatch",
  });
  const point = await save(null, 42, { write: { ...empty(11), name: " Before boss " } });
  expect(await at(11)).toMatchObject({ name: "Before boss", revisionId: point.id });
  await expect(save(point.id, 43, { write: { ...empty(11), name: "Race" } })).rejects.toMatchObject(
    { code: "slot_changed" },
  );
});
it("isolates the same slot number across two profiles of the same game", async () => {
  const other = (await f.repository.create("alice", release, "Second")).id;
  const [a, b] = await Promise.all([
    save(null, 7, { write: empty(1) }),
    f.service.publish(
      "alice",
      other,
      null,
      { kind: "game-save", releaseId: release },
      [{ name: "save.srm", bytes: Uint8Array.of(12) }],
      "game",
      false,
      { write: empty(1) },
    ),
  ]);
  expect((await at(1)).revisionId).toBe(a.id);
  expect((await f.repository.slots("alice", other))[0]?.revisionId).toBe(b.id);
  expect((await f.service.file("alice", a.id, "save.srm"))[0]).toBe(7);
  expect((await f.service.file("alice", b.id, "save.srm"))[0]).toBe(12);
});
it("preserves older history and refuses numbered slots on DOS", async () => {
  const old = await save(null, 1);
  await save(old.id, 2, { write: empty(10) });
  expect(await f.repository.read("alice", old.id)).toEqual(old);
  const dos = await f.repository.create("alice", release.replace("nes-", "dos-"), "DOS");
  await expect(f.repository.slots("alice", dos.id)).rejects.toMatchObject({
    code: "release_mismatch",
  });
});
