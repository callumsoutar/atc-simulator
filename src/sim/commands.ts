import type { Aircraft, Runway } from "./types";
import { normalizeHeading, quantize } from "./utils";

export type Command =
  | { type: "hdg"; value: number }
  | { type: "spd"; value: number }
  | { type: "alt"; value: number }
  | { type: "vs"; value: number }
  | { type: "app"; runwayId: string | null };

const normalizeRunwayId = (runwayId: string) => {
  const cleaned = runwayId.trim().toUpperCase();
  if (cleaned === "05") return "05R";
  if (cleaned === "23") return "23L";
  return cleaned;
};

export const parseCommands = (input: string): Command[] => {
  const chunks = input
    .split(";")
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  const commands: Command[] = [];
  for (const chunk of chunks) {
    const parts = chunk.split(/\s+/);
    const keyword = parts[0]?.toUpperCase() ?? "";
    const value = parts[1];

    if ((keyword === "HDG" || keyword === "H") && value) {
      commands.push({ type: "hdg", value: Number(value) });
    } else if ((keyword === "SPD" || keyword === "S") && value) {
      commands.push({ type: "spd", value: Number(value) });
    } else if ((keyword === "ALT" || keyword === "A") && value) {
      commands.push({ type: "alt", value: Number(value) });
    } else if ((keyword === "VS" || keyword === "V") && value) {
      commands.push({ type: "vs", value: Number(value) });
    } else if (keyword === "APP" || keyword === "APPR" || keyword === "APPROACH") {
      commands.push({ type: "app", runwayId: value ? normalizeRunwayId(value) : null });
    }
  }

  return commands;
};

export const applyCommands = (
  aircraft: Aircraft,
  commands: Command[],
  runways: Runway[],
  activeRunwayId?: string | null
) => {
  for (const command of commands) {
    if (command.type === "hdg") {
      aircraft.targetHdg = normalizeHeading(quantize(command.value, 10));
      aircraft.navMode = "vector";
      aircraft.ils = null;
    } else if (command.type === "spd") {
      aircraft.targetGs = Math.max(0, quantize(command.value, 5));
    } else if (command.type === "alt") {
      const target = Math.max(0, quantize(command.value, 100));
      aircraft.targetAlt = target;
      aircraft.assignedAlt = target;
    } else if (command.type === "vs") {
      aircraft.targetVs = command.value;
    } else if (command.type === "app") {
      const targetRunwayId = command.runwayId ?? activeRunwayId ?? null;
      if (!targetRunwayId) {
        aircraft.approach = null;
        aircraft.ils = null;
        continue;
      }
      const runway = runways.find((r) => r.id === normalizeRunwayId(targetRunwayId));
      if (runway) {
        aircraft.approach = {
          runwayId: runway.id,
          courseDeg: runway.heading,
          threshold: runway.threshold,
          glideslopeDeg: 3,
        };
        if (aircraft.ils && aircraft.ils.runwayId !== runway.id) {
          aircraft.ils = null;
        }
      }
    }
  }
};
