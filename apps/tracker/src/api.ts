import { parseStatusFilter, validateEntityFields } from "@minutiae/shared/entityApi";
import { isInSecretsFolder } from "@minutiae/shared/objectFolders";
import type {
  TrackerApi,
  TrackerEntityDetail,
  TrackerEntityRef,
  TrackerEntitySummary,
  TrackerEntityType,
  TrackerListFilter,
} from "@minutiae/shared/trackerApi";

import { ENTITY_SCHEMAS, toStoreFields } from "./entityFields";
import type { TrackerEntity, TrackerSnapshot } from "./model";
import {
  compareIssuesManual,
  getEntitiesOfType,
  resolveAreaForInitiative,
  resolveInitiativeForProject,
  resolveIssueAncestry,
} from "./query";
import type {
  CreateAreaInput,
  CreateInitiativeInput,
  CreateIssueInput,
  CreateProjectInput,
  TrackerStore,
  UpdateAreaPatch,
  UpdateInitiativePatch,
  UpdateIssuePatch,
  UpdateProjectPatch,
} from "./store";

/** A hand-written timestamp outside the Date range becomes null instead of failing the whole list. */
function toIsoOrNull(epochMs: number | null): string | null {
  if (epochMs === null) return null;
  const date = new Date(epochMs);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toRef(entity: { id: string; title: string } | null): TrackerEntityRef | null {
  return entity ? { id: entity.id, title: entity.title } : null;
}

function summarize(entity: TrackerEntity, snapshot: TrackerSnapshot): TrackerEntitySummary {
  const base = { type: entity.type, id: entity.id, title: entity.title, filePath: entity.filePath };
  switch (entity.type) {
    case "area":
      return { ...base, description: entity.description };
    case "initiative":
      return {
        ...base,
        status: entity.status,
        description: entity.description,
        color: entity.color,
        area: toRef(resolveAreaForInitiative(entity, snapshot.areas)),
      };
    case "project": {
      const initiative = resolveInitiativeForProject(entity, snapshot.initiatives);
      return {
        ...base,
        status: entity.status,
        description: entity.description,
        color: entity.color,
        initiative: toRef(initiative),
        area: toRef(initiative && resolveAreaForInitiative(initiative, snapshot.areas)),
      };
    }
    case "issue": {
      const ancestry = resolveIssueAncestry(entity, snapshot);
      return {
        ...base,
        status: entity.status,
        priority: entity.priority,
        labels: [...entity.labels],
        project: toRef(ancestry.project),
        initiative: toRef(ancestry.initiative),
        area: toRef(ancestry.area),
        createdAt: toIsoOrNull(entity.createdAt),
        startedAt: toIsoOrNull(entity.startedAt),
        completedAt: toIsoOrNull(entity.completedAt),
      };
    }
  }
}

function withoutSecrets<T extends { filePath: string }>(entities: readonly T[]): T[] {
  return entities.filter((entity) => !isInSecretsFolder(entity.filePath));
}

export function createTrackerApi(store: TrackerStore): TrackerApi {
  const visibleSnapshot = (): TrackerSnapshot => {
    const snapshot = store.getSnapshot();
    return {
      ...snapshot,
      areas: withoutSecrets(snapshot.areas),
      initiatives: withoutSecrets(snapshot.initiatives),
      projects: withoutSecrets(snapshot.projects),
      issues: withoutSecrets(snapshot.issues),
    };
  };
  const entitiesOf = (type: TrackerEntityType) => getEntitiesOfType(visibleSnapshot(), type);
  const validate = (
    type: TrackerEntityType,
    fields: Record<string, unknown>,
    mode: "create" | "update",
  ) =>
    validateEntityFields(type, ENTITY_SCHEMAS[type], fields, mode, (target) =>
      entitiesOf(target as TrackerEntityType),
    );

  const detail = async (type: TrackerEntityType, id: string): Promise<TrackerEntityDetail> => {
    const entity = entitiesOf(type).find((item) => item.id === id)!;
    return {
      ...summarize(entity, visibleSnapshot()),
      body: await store.readEntityBody(type, id),
    };
  };

  // The casts below are safe: validate has checked every value against its schema.
  const createInStore = (type: TrackerEntityType, fields: Record<string, unknown>) => {
    switch (type) {
      case "area":
        return store.createArea(fields as unknown as CreateAreaInput);
      case "initiative":
        return store.createInitiative(fields as unknown as CreateInitiativeInput);
      case "project":
        return store.createProject(fields as unknown as CreateProjectInput);
      case "issue":
        return store.createIssue(fields as unknown as CreateIssueInput);
    }
  };
  const updateInStore = (type: TrackerEntityType, id: string, patch: Record<string, unknown>) => {
    switch (type) {
      case "area":
        return store.updateArea(id, patch as UpdateAreaPatch);
      case "initiative":
        return store.updateInitiative(id, patch as UpdateInitiativePatch);
      case "project":
        return store.updateProject(id, patch as UpdateProjectPatch);
      case "issue":
        return store.updateIssue(id, patch as UpdateIssuePatch);
    }
  };

  return {
    version: 2,
    entitySchemas: ENTITY_SCHEMAS,
    listEntities(type, filter: TrackerListFilter = {}) {
      const status = parseStatusFilter(
        type,
        ENTITY_SCHEMAS[type],
        filter.status,
        type === "issue" ? "progressing" : null,
      );
      const snapshot = visibleSnapshot();
      const entities =
        type === "issue" ? [...snapshot.issues].sort(compareIssuesManual) : entitiesOf(type);
      return entities
        .filter((item) => status === null || ("status" in item && item.status === status))
        .map((item) => summarize(item, snapshot));
    },
    async getEntity(type, id) {
      return entitiesOf(type).some((item) => item.id === id) ? detail(type, id) : null;
    },
    async createEntity(type, fields) {
      validate(type, fields, "create");
      const created = await createInStore(type, toStoreFields(fields));
      return detail(type, created.id);
    },
    async updateEntity(type, id, fields) {
      if (!entitiesOf(type).some((item) => item.id === id)) return null;
      validate(type, fields, "update");
      const { body, ...patch } = toStoreFields(fields);
      if (Object.keys(patch).length > 0) await updateInStore(type, id, patch);
      if (typeof body === "string") {
        await store.updateEntityBody(type, id, await store.readEntityBody(type, id), body);
      }
      return detail(type, id);
    },
    async deleteEntity(type, id) {
      return entitiesOf(type).some((item) => item.id === id) && store.deleteEntity(type, id);
    },
  };
}
