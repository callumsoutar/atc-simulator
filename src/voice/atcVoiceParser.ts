import type { Command } from "../sim/commands";

export type VoiceIntent = {
  callsign: string | null;
  commands: Command[];
  directFix: string | null;
};

const DIGIT_WORDS: Record<string, string> = {
  ZERO: "0",
  OH: "0",
  O: "0",
  ONE: "1",
  TWO: "2",
  THREE: "3",
  FOUR: "4",
  FIVE: "5",
  SIX: "6",
  SEVEN: "7",
  EIGHT: "8",
  NINE: "9",
  NINER: "9",
};

const sanitize = (text: string) =>
  text
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const isDigitWord = (token: string) => Object.prototype.hasOwnProperty.call(DIGIT_WORDS, token);

const parseJoinedDigits = (tokens: string[]) => {
  if (tokens.length === 0) return null;
  if (tokens.every(isDigitWord)) {
    return Number(tokens.map((t) => DIGIT_WORDS[t]).join(""));
  }
  if (tokens.every((t) => /^\d$/.test(t))) {
    return Number(tokens.join(""));
  }
  return null;
};

const parseHeading = (tokens: string[], index: number) => {
  const window = tokens.slice(index + 1, index + 5);
  for (let length = 3; length >= 1; length -= 1) {
    const value = parseJoinedDigits(window.slice(0, length));
    if (value !== null && value >= 0 && value <= 360) return value;
  }
  const numeric = window.find((token) => /^\d{1,3}$/.test(token));
  if (numeric) {
    const value = Number(numeric);
    if (value >= 0 && value <= 360) return value;
  }
  return null;
};

const parseSpeed = (tokens: string[], index: number) => {
  const window = tokens.slice(index + 1, index + 4);
  for (let length = 3; length >= 1; length -= 1) {
    const value = parseJoinedDigits(window.slice(0, length));
    if (value !== null && value >= 80 && value <= 350) return value;
  }
  const numeric = window.find((token) => /^\d{2,3}$/.test(token));
  return numeric ? Number(numeric) : null;
};

const parseAltitude = (tokens: string[], startIndex: number) => {
  const window = tokens.slice(startIndex, startIndex + 8);
  const flIndex = window.findIndex((token) => token === "FLIGHT");
  if (flIndex >= 0 && window[flIndex + 1] === "LEVEL") {
    const levelTokens = window.slice(flIndex + 2, flIndex + 5);
    const level = parseJoinedDigits(levelTokens.filter((token) => !["TO", "AND"].includes(token)));
    if (level !== null) return level * 100;
  }

  const flToken = window.find((token) => /^FL\d{2,3}$/.test(token));
  if (flToken) return Number(flToken.slice(2)) * 100;

  const splitNumeric = (() => {
    for (let i = 0; i < window.length - 1; i += 1) {
      const a = window[i];
      const b = window[i + 1];
      if (/^\d{1,2}$/.test(a) && /^\d{3}$/.test(b)) {
        const value = Number(`${a}${b}`);
        if (value >= 1000 && value <= 45000) return value;
      }
    }
    return null;
  })();
  if (splitNumeric !== null) return splitNumeric;

  const numeric = window.find((token) => /^\d{3,5}$/.test(token) && Number(token) > 0);
  if (numeric) return Number(numeric);

  const thousandIndex = window.findIndex((token) => token === "THOUSAND");
  if (thousandIndex > 0) {
    const before = parseJoinedDigits(window.slice(0, thousandIndex));
    if (before !== null) {
      let altitude = before * 1000;
      const hundredIndex = window.findIndex((token) => token === "HUNDRED");
      if (hundredIndex > thousandIndex + 1) {
        const hundreds = parseJoinedDigits(window.slice(thousandIndex + 1, hundredIndex));
        if (hundreds !== null) altitude += hundreds * 100;
      }
      return altitude;
    }
  }

  return null;
};

const parseRunway = (tokens: string[]) => {
  const runwayIndex = tokens.findIndex((token) => token === "RUNWAY");
  if (runwayIndex >= 0) {
    const a = tokens[runwayIndex + 1] ?? "";
    const b = tokens[runwayIndex + 2] ?? "";
    if (/^\d{2}[LRC]$/.test(a)) return a;
    if (/^\d{2}$/.test(a) && /^[LRC]$/.test(b)) return `${a}${b}`;
  }

  const ilsIndex = tokens.findIndex((token) => token === "ILS");
  if (ilsIndex >= 0) {
    const a = tokens[ilsIndex + 1] ?? "";
    const b = tokens[ilsIndex + 2] ?? "";
    if (/^\d{2}[LRC]$/.test(a)) return a;
    if (/^\d{2}$/.test(a) && /^[LRC]$/.test(b)) return `${a}${b}`;
  }

  return null;
};

const parseDirectFix = (tokens: string[]) => {
  const directIndex = tokens.findIndex((token) => token === "DIRECT");
  if (directIndex < 0) return null;
  const candidate = tokens[directIndex + 1] ?? "";
  if (/^[A-Z]{5}$/.test(candidate)) return candidate;
  return null;
};

const parseCallsignNumber = (tokens: string[], startIndex: number) => {
  const first = tokens[startIndex] ?? "";
  if (/^\d{2,4}$/.test(first)) return Number(first);

  const second = tokens[startIndex + 1] ?? "";
  if (/^\d{1,2}$/.test(first) && /^\d{3}$/.test(second)) {
    return Number(`${first}${second}`);
  }

  const window = tokens.slice(startIndex, startIndex + 4);
  for (let length = 3; length >= 1; length -= 1) {
    const value = parseJoinedDigits(window.slice(0, length));
    if (value !== null && value >= 10 && value <= 9999) return value;
  }
  return null;
};

const matchNzCallsign = (knownCallsigns: string[], number: number) => {
  for (const callsign of knownCallsigns) {
    const upper = callsign.toUpperCase();
    if (!upper.startsWith("NZ")) continue;
    const suffix = upper.slice(2);
    if (!/^\d+$/.test(suffix)) continue;
    if (Number(suffix) === number) return callsign;
  }
  return null;
};

const resolveCallsign = (
  text: string,
  knownCallsigns: string[],
  selectedCallsign: string | null
) => {
  const collapsed = text.replace(/[^A-Z0-9]/g, "");
  for (const callsign of knownCallsigns) {
    const c = callsign.toUpperCase();
    if (collapsed.includes(c)) return callsign;
  }

  const tokens = sanitize(text).split(" ").filter(Boolean);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];

    if (/^NZ\d{2,4}$/.test(token)) {
      const number = Number(token.slice(2));
      const match = matchNzCallsign(knownCallsigns, number);
      if (match) return match;
    }

    if (token === "NZ") {
      const number = parseCallsignNumber(tokens, i + 1);
      if (number !== null) {
        const match = matchNzCallsign(knownCallsigns, number);
        if (match) return match;
      }
    }

    if (token === "NEW" && tokens[i + 1] === "ZEALAND") {
      const number = parseCallsignNumber(tokens, i + 2);
      if (number !== null) {
        const match = matchNzCallsign(knownCallsigns, number);
        if (match) return match;
      }
    }

    if (token === "AIR" && tokens[i + 1] === "NEW" && tokens[i + 2] === "ZEALAND") {
      const number = parseCallsignNumber(tokens, i + 3);
      if (number !== null) {
        const match = matchNzCallsign(knownCallsigns, number);
        if (match) return match;
      }
    }
  }

  return selectedCallsign;
};

export const parseVoiceIntent = (
  transcript: string,
  knownCallsigns: string[],
  selectedCallsign: string | null
): VoiceIntent => {
  const clean = sanitize(transcript);
  const tokens = clean.split(" ").filter(Boolean);
  const commands: Command[] = [];

  const headingIndex = tokens.findIndex((token) => token === "HEADING" || token === "HDG");
  if (headingIndex >= 0) {
    const heading = parseHeading(tokens, headingIndex);
    if (heading !== null) commands.push({ type: "hdg", value: heading });
  }

  const speedIndex = tokens.findIndex((token) => token === "SPEED" || token === "SPD");
  if (speedIndex >= 0) {
    const speed = parseSpeed(tokens, speedIndex);
    if (speed !== null) commands.push({ type: "spd", value: speed });
  }

  const altitudeKeyIndex = tokens.findIndex((token) =>
    ["DESCEND", "DESCENT", "DECENT", "CLIMB", "MAINTAIN", "ALTITUDE", "ALT"].includes(token)
  );
  if (altitudeKeyIndex >= 0) {
    const altitude = parseAltitude(tokens, altitudeKeyIndex + 1);
    if (altitude !== null) commands.push({ type: "alt", value: altitude });
  }

  if (tokens.includes("APPROACH") || tokens.includes("ILS") || tokens.includes("APP")) {
    const runway = parseRunway(tokens);
    commands.push({ type: "app", runwayId: runway ?? null });
  }

  return {
    callsign: resolveCallsign(clean, knownCallsigns, selectedCallsign),
    commands,
    directFix: parseDirectFix(tokens),
  };
};

export const buildReadbackText = (callsign: string, intent: VoiceIntent) => {
  const parts: string[] = [];
  intent.commands.forEach((command) => {
    if (command.type === "hdg") {
      parts.push(`turning heading ${command.value.toString().padStart(3, "0")}`);
    } else if (command.type === "spd") {
      parts.push(`speed ${command.value} knots`);
    } else if (command.type === "alt") {
      parts.push(`altitude ${command.value} feet`);
    } else if (command.type === "app") {
      const suffix = command.runwayId ? ` runway ${command.runwayId}` : "";
      parts.push(`assigned approach${suffix}`);
    }
  });
  if (intent.directFix) {
    parts.push(`direct ${intent.directFix}`);
  }
  if (parts.length === 0) {
    return `${callsign} say again`;
  }
  return `${parts.join(", ")}, ${callsign}`;
};
