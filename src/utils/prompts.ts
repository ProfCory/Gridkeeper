import { BattleBoardState, TokenEntity } from '../types/board';
import {
  buildObstacleMap,
  checkLineOfSight,
  formatZFeet,
  getDirectionLabel,
  parseCoord,
} from './coordinates';

/**
 * Format a single token's compact tactical tag string for LLM GM context.
 */
export function formatTokenContextLine(token: TokenEntity): string {
  const z = token.z ?? 0;
  const zLabel =
    z > 0 ? ` Z ${formatZFeet(z)} (Flying)` : z < 0 ? ` Z ${formatZFeet(z)} (Tunneling)` : '';
  const parts: string[] = [
    `${token.name} [${token.id}] (${token.faction}) @ ${token.pos}${zLabel}`,
    `HP ${token.hp}/${token.maxHp}`,
  ];
  if (token.initiative !== undefined) parts.push(`INIT ${token.initiative}`);
  if (token.ac !== undefined) parts.push(`AC ${token.ac}`);
  if (token.speed !== undefined) parts.push(`SPD ${token.speed}ft`);
  if (token.prevPos && token.prevPos !== token.pos) {
    parts.push(`prev ${token.prevPos}`);
  }
  if (token.conditions && token.conditions.length > 0) {
    parts.push(`Conditions: [${token.conditions.join(', ')}]`);
  }
  if (token.tags && Object.keys(token.tags).length > 0) {
    const tagList = Object.entries(token.tags)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ');
    parts.push(`Tags: {${tagList}}`);
  }
  if (token.notes) {
    parts.push(`Note: "${token.notes}"`);
  }
  return `- ${parts.join(' | ')}`;
}

/**
 * Generate a concise chess-style movement / action prompt for pasting into an LLM chat.
 */
export function buildMovementPrompt(params: {
  board: BattleBoardState;
  actor: TokenEntity;
  fromCoord: string;
  toCoord: string;
  fromZ?: number;
  toZ?: number;
  targetToken?: TokenEntity | null;
  actionNote?: string;
  driveFileName?: string;
}): string {
  const {
    board,
    actor,
    fromCoord,
    toCoord,
    fromZ = actor.z ?? 0,
    toZ = actor.z ?? 0,
    targetToken,
    actionNote,
    driveFileName,
  } = params;
  const fromPt = parseCoord(fromCoord);
  const toPt = parseCoord(toCoord);
  const obstacleMap = buildObstacleMap(board.obstacles, board.grid);
  const hasZChange = fromZ !== toZ;
  const hasNonZeroZ = fromZ !== 0 || toZ !== 0;

  const zMoveSuffix = hasZChange
    ? `, Z ${formatZFeet(fromZ)} -> ${formatZFeet(toZ)} (${
        toZ > fromZ
          ? `ascend ${toZ - fromZ} ft`
          : `descend ${fromZ - toZ} ft`
      }${toZ > 0 ? ', flying' : toZ < 0 ? ', tunneling' : ', ground'})`
    : toZ !== 0
      ? ` at Z ${formatZFeet(toZ)} (${toZ > 0 ? 'flying' : 'tunneling'})`
      : '';

  let moveSummary = `${actor.name} (${actor.id}) stays at ${toCoord}${zMoveSuffix}`;
  if (fromPt && toPt && (fromCoord !== toCoord || hasZChange)) {
    const horizCells = Math.max(
      Math.abs(toPt.x - fromPt.x),
      Math.abs(toPt.y - fromPt.y)
    );
    const horizFeet = horizCells * board.grid.cellFeet;
    const totalFeet = Math.max(horizFeet, Math.abs(toZ - fromZ));
    const totalSq = Math.ceil(totalFeet / Math.max(1, board.grid.cellFeet));
    const dir = fromCoord !== toCoord ? ` ${getDirectionLabel(fromPt, toPt)}` : '';
    moveSummary = `MOVE ${actor.name} (${actor.id}): ${fromCoord} -> ${toCoord} (${totalSq} sq / ${totalFeet} ft${dir})${zMoveSuffix}`;
  }

  const lines: string[] = [
    `[Round ${board.round} | ${board.title}]`,
    moveSummary,
    `Actor State: HP ${actor.hp}/${actor.maxHp}${
      actor.initiative !== undefined ? `, INIT ${actor.initiative}` : ''
    }${actor.ac !== undefined ? `, AC ${actor.ac}` : ''}${
      hasNonZeroZ
        ? `, Z ${formatZFeet(toZ)} (${
            toZ > 0 ? 'Flying' : toZ < 0 ? 'Tunneling' : 'Ground'
          })`
        : ''
    }${
      actor.conditions && actor.conditions.length > 0
        ? `, Conditions: [${actor.conditions.join(', ')}]`
        : ''
    }`,
  ];

  if (actor.tags && Object.keys(actor.tags).length > 0) {
    const tagSummary = Object.entries(actor.tags)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
    lines.push(`Tracked Tags: ${tagSummary}`);
  }

  if (targetToken && toPt) {
    const targetPt = parseCoord(targetToken.pos);
    if (targetPt) {
      const targetZ = targetToken.z ?? 0;
      const los = checkLineOfSight(
        toPt,
        targetPt,
        obstacleMap,
        board.grid.cellFeet,
        toZ,
        targetZ
      );
      const band =
        los.distanceFeet <= 5
          ? 'Melee'
          : los.distanceFeet <= 30
            ? 'Close'
            : los.distanceFeet <= 60
              ? 'Far'
              : 'Distant';
      const targetZText = targetZ !== 0 ? ` Z ${formatZFeet(targetZ)}` : '';
      const dzNote =
        los.verticalDeltaFeet !== 0
          ? `, ΔZ ${formatZFeet(los.verticalDeltaFeet)}`
          : '';
      lines.push(
        `Target: ${targetToken.name} (${targetToken.id}) @ ${targetToken.pos}${targetZText} | Range: ${los.distanceFeet} ft (${band}${dzNote}) | LOS: ${
          !los.clear
            ? `BLOCKED at ${los.blockedAt?.coord} (${los.blockedAt?.obstacleName})`
            : los.inCover
              ? `IN COVER via ${los.coverAt?.coord} (${los.coverAt?.obstacleName})`
              : 'CLEAR'
        }`
      );
    }
  }

  if (actionNote && actionNote.trim()) {
    lines.push(`Action: ${actionNote.trim()}`);
  }

  lines.push(
    driveFileName
      ? `GM Instruction: Resolve this turn and update "${driveFileName}" in Google Drive (keep JSON valid, update token pos/z/prevPos/path/hp/conditions/tags/log).`
      : `GM Instruction: Resolve this turn and update the shared battle board JSON file (update pos, optional z in feet, prevPos, path, hp, conditions, tags, and log).`
  );

  return lines.join('\n');
}

/**
 * Generate a compact active-context snapshot of the full board for an LLM Game Master.
 */
export function buildActiveContextSnapshot(
  board: BattleBoardState,
  selectedTokenId?: string | null,
  driveFileName?: string
): string {
  const obstacleMap = buildObstacleMap(board.obstacles, board.grid);
  const lines: string[] = [
    `# Battle Board Context: ${board.title}`,
    `Round: ${board.round} | Grid: ${board.grid.cols}x${board.grid.rows} (${board.grid.cellFeet} ft/sq, A1 top-left, cols A-Z, AA-AZ, BA-BH)`,
  ];

  if (driveFileName) {
    lines.push(`Shared Drive File: ${driveFileName}`);
  }
  if (board.notes) {
    lines.push(`Scene Notes: ${board.notes}`);
  }

  lines.push('', '## Trackable Entities');
  for (const token of board.tokens) {
    lines.push(formatTokenContextLine(token));
  }

  const selected = board.tokens.find((t) => t.id === selectedTokenId);
  if (selected) {
    const origin = parseCoord(selected.pos);
    if (origin) {
      const originZ = selected.z ?? 0;
      const originZText = originZ !== 0 ? ` Z ${formatZFeet(originZ)}` : '';
      lines.push(
        '',
        `## Line of Sight from ${selected.name} (${selected.pos}${originZText})`
      );
      for (const other of board.tokens) {
        if (other.id === selected.id) continue;
        const target = parseCoord(other.pos);
        if (!target) continue;
        const targetZ = other.z ?? 0;
        const los = checkLineOfSight(
          origin,
          target,
          obstacleMap,
          board.grid.cellFeet,
          originZ,
          targetZ
        );
        const otherZText = targetZ !== 0 ? ` Z ${formatZFeet(targetZ)}` : '';
        lines.push(
          `- ${other.name} @ ${other.pos}${otherZText}: ${los.distanceFeet} ft (${los.distanceCells} sq) — ${
            !los.clear
              ? `BLOCKED at ${los.blockedAt?.coord} (${los.blockedAt?.obstacleName})`
              : los.inCover
                ? `IN COVER via ${los.coverAt?.coord} (${los.coverAt?.obstacleName})`
                : 'CLEAR LOS'
          }`
        );
      }
    }
  }

  if (board.obstacles.length > 0) {
    lines.push('', '## Key Obstacles & Doors');
    for (const obs of board.obstacles) {
      const span =
        obs.shape === 'cells'
          ? (obs.cells || []).join(', ')
          : `${obs.from || '?'}..${obs.to || '?'}${obs.hollow ? ' (hollow rect)' : ''}`;
      const stateStr = obs.state ? ` [${obs.state}]` : '';
      const heightStr =
        obs.heightFt !== undefined ? ` height=${obs.heightFt}ft` : '';
      lines.push(
        `- ${obs.name || obs.kind} (${obs.kind}${stateStr}) @ ${span} | blocksLOS=${obs.blocksLos} blocksMove=${obs.blocksMove}${heightStr}`
      );
    }
  }

  if (board.interactives.length > 0) {
    lines.push('', '## Interactive Elements');
    for (const item of board.interactives) {
      const tagStr =
        item.tags && Object.keys(item.tags).length > 0
          ? ` | ${Object.entries(item.tags)
              .map(([k, v]) => `${k}=${v}`)
              .join(', ')}`
          : '';
      const zStr = item.z ? ` Z ${formatZFeet(item.z)}` : '';
      lines.push(
        `- ${item.name} (${item.kind}) @ ${item.pos}${zStr} | state=${item.state}${tagStr}${
          item.notes ? ` | ${item.notes}` : ''
        }`
      );
    }
  }

  return lines.join('\n');
}

/**
 * Generate instructions for an LLM in chat on how to safely edit the shared Drive JSON file.
 */
export function buildLlmSchemaInstructions(
  board: BattleBoardState,
  driveFileName?: string,
  questFileName?: string,
  gmSecretFileName?: string
): string {
  const companionDocs: string[] = [];
  if (questFileName) {
    companionDocs.push(
      `- Player Quest Tracker ("${questFileName}"): Keep player-visible quests, active objectives, known NPCs, clues, rumors, and party inventory/reminders up to date in Markdown.`
    );
  } else {
    companionDocs.push(
      `- Player Quest Tracker (quest-tracker.md): Keep player-visible quests, objectives, known NPCs, clues, and reminders up to date in Markdown.`
    );
  }
  if (gmSecretFileName) {
    companionDocs.push(
      `- GM Secrets & Plans ("${gmSecretFileName}"): Store hidden plots, unrevealed traps, enemy motives, future encounters, and DC checks here. Never leak this file into player-facing quest notes.`
    );
  } else {
    companionDocs.push(
      `- GM Secrets & Plans (gm-secrets.md): Store hidden plots, unrevealed traps, enemy motives, future encounters, and secret clocks here (spoiler-sealed in the player UI).`
    );
  }

  return `You are acting as the GM for "${board.title}" using a shared JSON battle board${
    driveFileName ? ` stored in Google Drive file "${driveFileName}"` : ''
  }.

Coordinate System:
- ${board.grid.cols}x${board.grid.rows} chess-like grid (${board.grid.cellFeet} ft per square).
- Columns: A..Z (1-26), AA..AZ (27-52), BA..BH (53-60). Rows: 1..${board.grid.rows}. A1 is top-left.
- Optional Z-axis (only when flying or tunneling): add numeric "z" in feet on any token or interactive (>0 flying e.g. 20, <0 tunneling/burrowed e.g. -10, omit or 0 for ground level).

Companion Drive Files:
${companionDocs.join('\n')}

When updating the shared JSON file after a turn:
1. Keep valid JSON structure matching schemaVersion "1.0".
2. To move a token: set "prevPos" to its previous coordinate, update "pos" to the new coordinate, set optional "z" (feet) only if elevated/burrowed, and append the new coordinate to "path" (keep last 4-6 squares) so the board renders its movement vector.
3. Update "hp", "conditions", and freeform "tags" (e.g. Ammo, SpellSlots, Status) on tokens to preserve active context.
4. Obstacles support shape "line" (from/to), "rect" (from/to, optional hollow:true), or "cells" ([coords]), with "blocksLos", "blocksMove", optional "heightFt" (default 15ft for walls/pillars, 5ft for cover), and door "state" ("open" | "closed" | "locked").
5. Interactive elements (chest, trap, lever, light, portal, clue, objective) use "pos", optional "z", "state", and optional "tags" and "radius".
6. Increment "round" when a new round starts, set "updatedBy": "gm", and append a short entry to "log".`;
}
