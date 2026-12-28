import type {
  CanonicalPlace,
  RegionTag,
  SessionCandidate,
  SessionState,
  VerifiedFactEntry,
} from "../schema/domain";

export function createEmptySessionState(): SessionState {
  return {
    turnCount: 0,
    activeConstraints: [],
    candidatePool: [],
    verifiedFacts: [],
  };
}

export function cloneSessionState(state?: SessionState | null): SessionState {
  if (!state) return createEmptySessionState();
  return {
    turnCount: state.turnCount ?? 0,
    targetCity: state.targetCity,
    targetRegion: state.targetRegion,
    activeConstraints: [...(state.activeConstraints || [])],
    candidatePool: (state.candidatePool || []).map((c) => ({ ...c })),
    verifiedFacts: (state.verifiedFacts || []).map((f) => ({ ...f })),
  };
}

export interface SessionStatePatch {
  targetCity?: string;
  targetRegion?: RegionTag;
  addConstraints?: string[];
  removeConstraints?: string[];
  upsertCandidates?: SessionCandidate[];
  eliminateCandidates?: Array<{ name: string; reason: string }>;
  addVerifiedFacts?: VerifiedFactEntry[];
}

function normKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

export function applySessionStatePatch(
  state: SessionState,
  patch: SessionStatePatch
): SessionState {
  const next = cloneSessionState(state);

  if (patch.targetCity) next.targetCity = patch.targetCity.trim();
  if (patch.targetRegion) next.targetRegion = patch.targetRegion;

  if (patch.removeConstraints?.length) {
    const removeSet = new Set(patch.removeConstraints.map(normKey));
    next.activeConstraints = next.activeConstraints.filter(
      (c) => !removeSet.has(normKey(c))
    );
  }

  if (patch.addConstraints?.length) {
    for (const raw of patch.addConstraints) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      if (!next.activeConstraints.some((c) => normKey(c) === normKey(cleaned))) {
        next.activeConstraints.push(cleaned);
      }
    }
    next.activeConstraints = next.activeConstraints.slice(-16);
  }

  if (patch.upsertCandidates?.length) {
    for (const cand of patch.upsertCandidates) {
      const key = normKey(cand.name);
      if (!key) continue;
      const idx = next.candidatePool.findIndex((c) => normKey(c.name) === key);
      if (idx >= 0) {
        next.candidatePool[idx] = { ...next.candidatePool[idx], ...cand };
      } else {
        next.candidatePool.push({ ...cand });
      }
    }
    next.candidatePool = next.candidatePool.slice(-24);
  }

  if (patch.eliminateCandidates?.length) {
    for (const el of patch.eliminateCandidates) {
      const key = normKey(el.name);
      if (!key) continue;
      const idx = next.candidatePool.findIndex((c) => normKey(c.name) === key);
      if (idx >= 0) {
        next.candidatePool[idx] = {
          ...next.candidatePool[idx],
          status: "eliminated",
          reason: el.reason.trim(),
        };
      } else {
        next.candidatePool.push({
          name: el.name.trim(),
          status: "eliminated",
          reason: el.reason.trim(),
        });
      }
    }
  }

  if (patch.addVerifiedFacts?.length) {
    for (const entry of patch.addVerifiedFacts) {
      const eKey = `${normKey(entry.entity)}::${normKey(entry.fact)}`;
      if (
        !next.verifiedFacts.some(
          (f) => `${normKey(f.entity)}::${normKey(f.fact)}` === eKey
        )
      ) {
        next.verifiedFacts.push({
          entity: entry.entity.trim(),
          fact: entry.fact.trim(),
          source: entry.source.trim(),
        });
      }
    }
    next.verifiedFacts = next.verifiedFacts.slice(-24);
  }

  return next;
}

export function recordPresentedPlacesInState(
  state: SessionState,
  city: string,
  places: CanonicalPlace[],
  providerLabel: string
): SessionState {
  const candidates: SessionCandidate[] = places.map((p) => ({
    name: p.name,
    city,
    category: p.category,
    note: p.editorialSummary || p.address,
    status: "active",
  }));

  const facts: VerifiedFactEntry[] = [];
  for (const p of places) {
    if (p.openingHours) {
      facts.push({
        entity: p.name,
        fact: `营业时间：${p.openingHours}`,
        source: providerLabel,
      });
    }
    if (p.address) {
      facts.push({
        entity: p.name,
        fact: `地址：${p.address}`,
        source: providerLabel,
      });
    }
  }

  return applySessionStatePatch(state, {
    targetCity: city,
    upsertCandidates: candidates,
    addVerifiedFacts: facts,
  });
}

export function formatSessionStateForPrompt(state: SessionState): string {
  const hasAnything =
    Boolean(state.targetCity) ||
    state.activeConstraints.length > 0 ||
    state.candidatePool.length > 0 ||
    state.verifiedFacts.length > 0;

  if (!hasAnything) {
    return "当前为第 1 轮或尚无累积多轮状态。若用户提出硬约束、排除某店或进入多轮筛选，可调用 `update_session_state` 保持状态清晰。";
  }

  const lines: string[] = [];
  if (state.targetCity || state.targetRegion) {
    lines.push(
      `- 当前目标区域：${state.targetCity || "未指定城市"}（区域判断：${state.targetRegion || "GLOBAL"}，第 ${state.turnCount + 1} 轮）`
    );
  }
  if (state.activeConstraints.length > 0) {
    lines.push(
      `- 已叠加硬条件（必须全部遵守，除非用户明确取消）：\n${state.activeConstraints
        .map((c) => `  - ${c}`)
        .join("\n")}`
    );
  }
  const active = state.candidatePool.filter((c) => c.status === "active");
  const eliminated = state.candidatePool.filter((c) => c.status === "eliminated");
  if (active.length > 0) {
    lines.push(
      `- 当前在池候选（追问时优先顺承本名单，有增删必交代理由）：\n${active
        .map((c) => `  - ${c.name}${c.note ? `（${c.note}）` : ""}`)
        .join("\n")}`
    );
  }
  if (eliminated.length > 0) {
    lines.push(
      `- 已淘汰候选（严禁无故回潮重推）：\n${eliminated
        .map((c) => `  - ${c.name}${c.reason ? `：${c.reason}` : ""}`)
        .join("\n")}`
    );
  }
  if (state.verifiedFacts.length > 0) {
    lines.push(
      `- 前轮已核实事实账本（保持前后口径一致；若有新证据变更须显式说明纠偏）：\n${state.verifiedFacts
        .slice(-10)
        .map((f) => `  - ${f.entity}｜${f.fact}（来源：${f.source}）`)
        .join("\n")}`
    );
  }
  return lines.join("\n");
}
