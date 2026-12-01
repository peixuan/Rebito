import type { FastifyInstance } from "fastify";
import type { CustomSlotEdit, SlotTarget } from "../domain/console-slots.ts";
import type { RevisionRepository } from "../storage/revisions.ts";
import { identifier, idParameters, slotTarget } from "./http-schema.ts";

const name = { type: "string", minLength: 1, maxLength: 60, pattern: "\\S" };
const customEdit = {
  type: "object",
  additionalProperties: false,
  required: ["action"],
  properties: { action: { enum: ["copy", "rename", "delete"] }, name, revisionId: identifier },
  oneOf: [
    { properties: { action: { const: "copy" } }, required: ["name", "revisionId"] },
    {
      properties: { action: { const: "rename" } },
      required: ["name"],
      not: { required: ["revisionId"] },
    },
    {
      properties: { action: { const: "delete" } },
      not: { anyOf: [{ required: ["name"] }, { required: ["revisionId"] }] },
    },
  ],
};

export function registerSlotRoutes(app: FastifyInstance, revisions: RevisionRepository) {
  const path = "/api/profiles/:id/slots";
  type Params = { Params: { id: string } };
  app.get<Params>(path, { schema: { params: idParameters } }, (request) =>
    revisions.slots(request.ownerId, request.params.id),
  );
  app.post<Params & { Body: { target: SlotTarget; edit: CustomSlotEdit } }>(
    path,
    {
      config: { rotateHistory: true },
      schema: {
        params: idParameters,
        body: {
          type: "object",
          required: ["target", "edit"],
          additionalProperties: false,
          properties: { target: slotTarget, edit: customEdit },
        },
      },
    },
    async (request) => {
      await revisions.editSlot(
        request.ownerId,
        request.params.id,
        request.body.target,
        request.body.edit,
      );
      return { ok: true };
    },
  );
}
