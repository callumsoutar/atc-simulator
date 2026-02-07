import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Aircraft, GameConfig, Vec2, World } from "./sim/types";
import { applyCommands, parseCommands } from "./sim/commands";
import { DEFAULT_GAME_CONFIG, createWorld, updateWorld } from "./sim/world";
import {
  createViewState,
  IntentPreview,
  MeasurementOverlay,
  pixelsPerNm,
  renderRadar,
  screenToWorld,
  worldToScreen,
} from "./render/radar";
import { bearingDeg, distanceNm, normalizeHeading, quantize } from "./sim/utils";
import { createNZAAProcedures } from "./sim/procedures/nzaa";
import { buildNZAAFlightPlans } from "./sim/flightPlans/nzaa-domestic";
import TopSystemBar from "./components/radar/topbar/TopSystemBar";
import TopControlPanel from "./components/radar/topbar/TopControlPanel";
import type { AircraftRow, TopbarToggleName } from "./components/radar/topbar/topbar.types";
import { parseVoiceIntent, buildReadbackText } from "./voice/atcVoiceParser";
import { startWavRecorder, type WavRecorder } from "./voice/recorder";
import { transcribeWav } from "./voice/sttClient";

const FIXED_DT = 1 / 30;
const DEFAULT_TOPBAR_HEIGHT_PX = 148;
const DEFAULT_TX_FREQUENCY = "118.400";
const DEFAULT_RX_FREQUENCY = "127.200";
const DEFAULT_FACILITY_LABEL = "NZAA_APP [APP]";

const snapshotWorld = (world: World) =>
  world.aircraft.map((ac) => ({
    id: ac.id,
    callsign: ac.callsign,
    wake: ac.wake,
    aircraftType: ac.aircraftType,
    destination: ac.destination,
    arrival: ac.arrival,
    type: ac.type,
    alt: quantize(ac.alt, 100),
    gs: quantize(ac.gs, 5),
    hdg: quantize(ac.hdg, 10),
    vs: Math.round(ac.vs),
    assignedAlt: ac.assignedAlt,
    approach: ac.approach?.runwayId ?? null,
    dep:
      ac.type === "arrival"
        ? world.flightPlans[ac.flightPlanId ?? ""]?.origin ?? "NZ??"
        : "NZAA",
    pos: { ...ac.pos },
  }));

const callsignToSsr = (callsign: string) => {
  let hash = 0;
  for (let i = 0; i < callsign.length; i += 1) {
    hash = (hash * 31 + callsign.charCodeAt(i)) % 1000;
  }
  return (5000 + hash).toString().padStart(4, "0");
};

const formatEtaZulu = (etaSec: number | null) => {
  if (etaSec === null || !Number.isFinite(etaSec) || etaSec < 0) return "--:--";
  const now = Date.now();
  const eta = new Date(now + etaSec * 1000);
  return eta.toISOString().slice(11, 16);
};

const findClosestAircraft = (
  world: World,
  view: ReturnType<typeof createViewState>,
  point: Vec2
): Aircraft | null => {
  const scale = pixelsPerNm(view);
  const radiusNm = 10 / scale;
  let best: Aircraft | null = null;
  let bestDist = Infinity;
  for (const ac of world.aircraft) {
    const dist = distanceNm(ac.pos, point);
    if (dist < radiusNm && dist < bestDist) {
      best = ac;
      bestDist = dist;
    }
  }
  return best;
};

const buildMeasurementOverlay = (
  world: World,
  selectedId: string | null,
  cursor: Vec2 | null
): MeasurementOverlay | null => {
  if (!selectedId || !cursor) return null;
  const aircraft = world.aircraft.find((ac) => ac.id === selectedId);
  if (!aircraft) return null;

  const distance = distanceNm(aircraft.pos, cursor);
  const bearing = normalizeHeading(bearingDeg(aircraft.pos, cursor));
  const speedKts = Math.max(0, aircraft.targetGs ?? aircraft.gs);
  const etaSec = speedKts > 30 ? (distance / speedKts) * 3600 : null;

  return {
    callsign: aircraft.callsign,
    from: aircraft.pos,
    to: cursor,
    distanceNm: distance,
    bearingDeg: bearing,
    headingDeg: bearing,
    speedKts,
    etaSec,
  };
};

const App = () => {
  const { runways, procedures } = useMemo(() => createNZAAProcedures(), []);
  const fixPositions = useMemo(() => {
    const entries: Record<string, Vec2> = {};
    Object.entries(procedures.fixes).forEach(([id, fix]) => {
      entries[id] = fix.pos;
    });
    return entries;
  }, [procedures]);
  const starRoutes = useMemo(() => {
    const routes: Record<string, Vec2[]> = {};
    procedures.stars.forEach((star) => {
      const points = star.fixes
        .map((fixId) => procedures.fixes[fixId]?.pos)
        .filter(Boolean) as Vec2[];
      if (points.length > 0) {
        routes[star.label] = points;
      }
    });
    return routes;
  }, [procedures]);
  const flightPlans = useMemo(() => buildNZAAFlightPlans(procedures), [procedures]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef(
    createWorld(runways, DEFAULT_GAME_CONFIG, starRoutes, flightPlans, fixPositions)
  );
  const viewRef = useRef(createViewState());
  const selectedIdRef = useRef<string | null>(null);
  const mouseWorldRef = useRef<Vec2 | null>(null);
  const activeRunwayRef = useRef<string | null>(runways[0]?.id ?? null);
  const visibleStarRunwaysRef = useRef<Set<string>>(new Set());
  const intentPreviewRef = useRef<IntentPreview | null>(null);
  const measureEnabledRef = useRef(false);
  const gameStartedRef = useRef(false);
  const conflictRef = useRef<Set<string>>(new Set());

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeRunwayId, setActiveRunwayId] = useState<string | null>(runways[0]?.id ?? null);
  const [starVisibility, setStarVisibility] = useState<Record<string, boolean>>(() => ({
    "05R": true,
    "23L": true,
  }));
  const [command, setCommand] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [snapshot, setSnapshot] = useState(() => snapshotWorld(worldRef.current));
  const [blockOffsets, setBlockOffsets] = useState<Record<string, Vec2>>({});
  const [gameConfig, setGameConfig] = useState<GameConfig>(() => DEFAULT_GAME_CONFIG);
  const [configOpen, setConfigOpen] = useState(true);
  const [gameStarted, setGameStarted] = useState(false);
  const [conflictCount, setConflictCount] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [voiceText, setVoiceText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [measureEnabled, setMeasureEnabled] = useState(false);
  const [topbarHeight, setTopbarHeight] = useState(DEFAULT_TOPBAR_HEIGHT_PX);
  const [showRunways, setShowRunways] = useState(true);
  const [showWaypoints, setShowWaypoints] = useState(true);
  const [editHeading, setEditHeading] = useState<number | null>(null);
  const [editAltitude, setEditAltitude] = useState<number | null>(null);
  const [editSpeed, setEditSpeed] = useState<number | null>(null);
  const [baseEdits, setBaseEdits] = useState<{
    heading: number | null;
    altitude: number | null;
    speed: number | null;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    aircraftId: string;
    x: number;
    y: number;
  } | null>(null);
  const [instructionAircraftId, setInstructionAircraftId] = useState<string | null>(null);
  const [instructionHeading, setInstructionHeading] = useState("");
  const [instructionAltitude, setInstructionAltitude] = useState("");
  const [instructionSpeed, setInstructionSpeed] = useState("");
  const [instructionApproachRunway, setInstructionApproachRunway] = useState<string>("__none__");
  const [instructionArrival, setInstructionArrival] = useState<string>("__none__");
  const [instructionModalPos, setInstructionModalPos] = useState({
    x: 24,
    y: DEFAULT_TOPBAR_HEIGHT_PX + 16,
  });
  const [directFix, setDirectFix] = useState("");
  const dragRef = useRef<{
    id: string;
    start: Vec2;
    origin: Vec2;
  } | null>(null);
  const instructionDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const recorderRef = useRef<WavRecorder | null>(null);
  const visibleStarRunways = useMemo(
    () => new Set(Object.keys(starVisibility).filter((key) => starVisibility[key])),
    [starVisibility]
  );
  const weatherSummary = useMemo(() => {
    if (gameConfig.weatherMode === "real" && gameConfig.metar.trim()) {
      return gameConfig.metar.trim();
    }
    return "NZAA 000000Z 00000KT CAVOK 18/10 Q1015";
  }, [gameConfig]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    activeRunwayRef.current = activeRunwayId;
  }, [activeRunwayId]);

  useEffect(() => {
    visibleStarRunwaysRef.current = visibleStarRunways;
  }, [visibleStarRunways]);

  useEffect(() => {
    worldRef.current.config = { ...gameConfig };
  }, [gameConfig]);

  useEffect(() => {
    worldRef.current.starRoutes = starRoutes;
    worldRef.current.flightPlans = flightPlans;
    worldRef.current.fixes = fixPositions;
  }, [starRoutes, flightPlans, fixPositions]);

  useEffect(() => {
    gameStartedRef.current = gameStarted;
  }, [gameStarted]);

  useEffect(() => {
    measureEnabledRef.current = measureEnabled;
  }, [measureEnabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      viewRef.current.size = { width: rect.width, height: rect.height };
    };

    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      acc += dt;

      while (acc >= FIXED_DT) {
        if (gameStartedRef.current) {
          updateWorld(worldRef.current, FIXED_DT, activeRunwayRef.current ?? undefined);
        }
        acc -= FIXED_DT;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const measurement =
            measureEnabledRef.current
              ? buildMeasurementOverlay(
                  worldRef.current,
                  selectedIdRef.current,
                  mouseWorldRef.current
                )
              : null;
          renderRadar(
            ctx,
            worldRef.current,
            viewRef.current,
            selectedIdRef.current,
            mouseWorldRef.current,
            procedures,
            activeRunwayRef.current,
            visibleStarRunwaysRef.current,
            intentPreviewRef.current,
            measurement,
            {
              showRunways,
              showStars: visibleStarRunwaysRef.current.size > 0,
              showWaypoints,
            }
          );
        }
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [showRunways, showWaypoints]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const world = worldRef.current;
      const starsByRunway = procedures.stars.reduce<Record<string, string[]>>((acc, star) => {
        acc[star.runwayId] = acc[star.runwayId] ?? [];
        acc[star.runwayId].push(star.id);
        return acc;
      }, {});

      for (const ac of world.aircraft) {
        if (ac.type === "arrival" && !ac.arrival) {
          const runway = activeRunwayRef.current;
          const list = runway ? starsByRunway[runway] : undefined;
          if (list && list.length > 0) {
            const assigned = list[Math.floor(Math.random() * list.length)];
            ac.arrival = assigned;
            ac.starId = assigned;
            ac.starIndex = 0;
            ac.navMode = "star";
          }
        }
      }

      const conflicts: Array<{
        key: string;
        a: string;
        b: string;
        dist: number;
        alt: number;
      }> = [];
      for (let i = 0; i < world.aircraft.length; i += 1) {
        for (let j = i + 1; j < world.aircraft.length; j += 1) {
          const a = world.aircraft[i];
          const b = world.aircraft[j];
          const dist = distanceNm(a.pos, b.pos);
          const altDiff = Math.abs(a.alt - b.alt);
          if (dist <= 3 && altDiff < 1000) {
            const key = [a.id, b.id].sort().join("|");
            conflicts.push({
              key,
              a: a.callsign,
              b: b.callsign,
              dist,
              alt: altDiff,
            });
          }
        }
      }
      const activeConflicts = conflictRef.current;
      const nextConflicts = new Set<string>();
      const newLogs: string[] = [];
      for (const conflict of conflicts) {
        nextConflicts.add(conflict.key);
        if (!activeConflicts.has(conflict.key)) {
          newLogs.push(
            `CONFLICT: ${conflict.a} / ${conflict.b} (${conflict.dist.toFixed(
              1
            )} NM, ${Math.round(conflict.alt)} ft)`
          );
        }
      }
      if (newLogs.length > 0) {
        setLog((prev) => [...newLogs, ...prev].slice(0, 8));
        setConflictCount((prev) => prev + newLogs.length);
      }
      conflictRef.current = nextConflicts;
      setSnapshot(snapshotWorld(worldRef.current));
    }, 250);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    setBlockOffsets((prev) => {
      const next = { ...prev };
      for (const item of snapshot) {
        if (!next[item.id]) {
          next[item.id] = { x: 14, y: -14 };
        }
      }
      return next;
    });
  }, [snapshot]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.start.x;
      const dy = event.clientY - drag.start.y;
      setBlockOffsets((prev) => ({
        ...prev,
        [drag.id]: { x: drag.origin.x + dx, y: drag.origin.y + dy },
      }));
    };

    const onPointerUp = () => {
      dragRef.current = null;
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const handleSubmit = () => {
    const world = worldRef.current;
    const selected = world.aircraft.find((ac) => ac.id === selectedId);
    if (!selected) {
      setLog((prev) => [`No aircraft selected.`, ...prev].slice(0, 8));
      return;
    }

    const commands = parseCommands(command);
    if (commands.length === 0) {
      setLog((prev) => [`Command not recognized.`, ...prev].slice(0, 8));
      return;
    }

    applyCommands(selected, commands, world.runways, activeRunwayId);
    setLog((prev) => [`${selected.callsign}: ${command}`, ...prev].slice(0, 8));
    setCommand("");
  };

  const applyDirectFixToAircraft = (callsign: string, fixId: string) => {
    const world = worldRef.current;
    const target = world.aircraft.find((ac) => ac.callsign === callsign);
    if (!target) return false;
    const fix = procedures.fixes[fixId];
    if (!fix) return false;
    target.targetHdg = bearingDeg(target.pos, fix.pos);
    target.navMode = "vector";
    target.ils = null;
    target.arrival = `DCT ${fixId}`;
    return true;
  };

  const applyVoiceTranscript = (transcript: string) => {
    const world = worldRef.current;
    const selected = selectedId ? world.aircraft.find((ac) => ac.id === selectedId) ?? null : null;
    const knownCallsigns = world.aircraft.map((ac) => ac.callsign);
    const intent = parseVoiceIntent(transcript, knownCallsigns, selected?.callsign ?? null);

    if (!intent.callsign) {
      setLog((prev) => [`VOICE: select aircraft or include callsign`, ...prev].slice(0, 8));
      return;
    }

    const target = world.aircraft.find((ac) => ac.callsign === intent.callsign);
    if (!target) {
      setLog((prev) => [`VOICE: callsign ${intent.callsign} not found`, ...prev].slice(0, 8));
      return;
    }

    setSelectedId(target.id);
    if (intent.commands.length > 0) {
      applyCommands(target, intent.commands, world.runways, activeRunwayId);
    }
    if (intent.directFix) {
      const ok = applyDirectFixToAircraft(intent.callsign, intent.directFix);
      if (!ok) {
        setLog((prev) => [`VOICE: unknown fix ${intent.directFix}`, ...prev].slice(0, 8));
        return;
      }
    }

    if (intent.commands.length === 0 && !intent.directFix) {
      setLog((prev) => [`VOICE: no command parsed`, ...prev].slice(0, 8));
      return;
    }

    const readback = buildReadbackText(intent.callsign, intent);
    setLog((prev) => [`READBACK: ${readback}`, `ATC: ${transcript}`, ...prev].slice(0, 8));
  };

  const startListening = async () => {
    try {
      if (isListening) return;
      setVoiceError(null);
      setVoiceText("");
      const recorder = await startWavRecorder();
      recorderRef.current = recorder;
      setIsListening(true);
    } catch (error) {
      setVoiceError(error instanceof Error ? error.message : "Unable to access microphone");
    }
  };

  const stopListening = async () => {
    try {
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (!recorder) return;
      const wav = await recorder.stop();
      setIsListening(false);
      const result = await transcribeWav(wav);
      const text = result.text.trim();
      setVoiceText(text);
      if (!text) {
        setVoiceError("No speech recognized");
        return;
      }
      applyVoiceTranscript(text);
    } catch (error) {
      setIsListening(false);
      setVoiceError(error instanceof Error ? error.message : "Voice command failed");
    }
  };

  const aircraftRows = useMemo<AircraftRow[]>(() => {
    const fallbackRunway = activeRunwayId ?? runways[0]?.id ?? "--";
    const runwayThreshold =
      runways.find((runway) => runway.id === activeRunwayId)?.threshold ?? runways[0]?.threshold ?? null;

    return snapshot.map((item) => {
      const assignedRunway = item.approach ?? fallbackRunway;
      const arrivalToken = item.arrival ? item.arrival.replace(/^DCT\s+/, "").trim() : "";
      const rwyStar =
        item.type === "arrival"
          ? `${assignedRunway} ${arrivalToken || "STAR"}`.trim()
          : `${assignedRunway} DEP`;

      const etaSec =
        runwayThreshold && item.gs > 30 ? (distanceNm(item.pos, runwayThreshold) / item.gs) * 3600 : null;

      return {
        callsign: item.callsign,
        rwyStar,
        ssr: callsignToSsr(item.callsign),
        hdg: quantize(item.hdg, 10),
        alt: quantize(item.alt, 100),
        speed: quantize(item.gs, 5),
        type: item.aircraftType,
        dep: item.dep,
        dest: item.destination,
        eta: formatEtaZulu(etaSec),
      };
    });
  }, [snapshot, activeRunwayId, runways]);
  const topStripBase = useMemo(
    () => ({
      txFrequency: DEFAULT_TX_FREQUENCY,
      rxFrequency: DEFAULT_RX_FREQUENCY,
      facilityLabel: DEFAULT_FACILITY_LABEL,
      metarText: weatherSummary,
    }),
    [weatherSummary]
  );
  const arrivalOptions = useMemo(
    () =>
      procedures.stars.map((star) => ({
        value: star.id,
        label: `${star.runwayId} ${star.label}`,
      })),
    [procedures]
  );

  const handleTopbarToggle = (name: TopbarToggleName, enabled: boolean) => {
    if (name === "runways") {
      setShowRunways(enabled);
      return;
    }
    if (name === "stars") {
      setStarVisibility((prev) =>
        Object.keys(prev).reduce<Record<string, boolean>>((acc, key) => {
          acc[key] = enabled;
          return acc;
        }, {})
      );
      return;
    }
    if (name === "waypoints") {
      setShowWaypoints(enabled);
      return;
    }
    if (name === "gameOptions") {
      setConfigOpen(true);
    }
  };

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dragState = {
      active: false,
      pointerId: 0,
      last: { x: 0, y: 0 },
      moved: false,
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragState.active = true;
      dragState.pointerId = event.pointerId;
      dragState.last = { x: event.clientX, y: event.clientY };
      dragState.moved = false;
      canvas.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragState.active) {
        updateMouse(event);
        return;
      }
      if (event.pointerId !== dragState.pointerId) return;

      const dx = event.clientX - dragState.last.x;
      const dy = event.clientY - dragState.last.y;
      dragState.last = { x: event.clientX, y: event.clientY };

      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        dragState.moved = true;
      }

      const view = viewRef.current;
      const scale = pixelsPerNm(view);
      view.center.x -= dx / scale;
      view.center.y += dy / scale;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId !== dragState.pointerId) return;
      dragState.active = false;
      canvas.releasePointerCapture(event.pointerId);

      if (!dragState.moved) {
        const rect = canvas.getBoundingClientRect();
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        const worldPoint = screenToWorld(point, viewRef.current);
        const candidate = findClosestAircraft(worldRef.current, viewRef.current, worldPoint);
        setSelectedId(candidate ? candidate.id : null);
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const view = viewRef.current;
      const rect = canvas.getBoundingClientRect();
      const cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const before = screenToWorld(cursor, view);
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      const nextZoom = Math.min(4, Math.max(0.5, view.zoom * factor));
      if (nextZoom !== view.zoom) {
        view.zoom = nextZoom;
        const after = screenToWorld(cursor, view);
        view.center.x += before.x - after.x;
        view.center.y += before.y - after.y;
      }
    };

    const updateMouse = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      mouseWorldRef.current = screenToWorld(point, viewRef.current);
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerleave", () => {
      mouseWorldRef.current = null;
    });
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.key.toLowerCase() !== "v") return;
      if (isListening) return;
      void startListening();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "v") return;
      if (!isListening) return;
      void stopListening();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [isListening]);

  const selectedInfo = useMemo(() => {
    if (!selectedId) return null;
    const world = worldRef.current;
    return world.aircraft.find((ac) => ac.id === selectedId) ?? null;
  }, [selectedId, snapshot]);
  const instructionAircraft = useMemo(() => {
    if (!instructionAircraftId) return null;
    return worldRef.current.aircraft.find((ac) => ac.id === instructionAircraftId) ?? null;
  }, [instructionAircraftId, snapshot]);

  useEffect(() => {
    if (!selectedInfo) {
      intentPreviewRef.current = null;
      return;
    }
    const modalIsDrivingPreview = instructionAircraftId === selectedInfo.id;
    const modalHeading = Number(instructionHeading);
    const modalSpeed = Number(instructionSpeed);
    const modalAltitude = Number(instructionAltitude);

    const headingRaw = modalIsDrivingPreview ? modalHeading : editHeading;
    const speedRaw = modalIsDrivingPreview ? modalSpeed : editSpeed;
    const altitudeRaw = modalIsDrivingPreview ? modalAltitude : editAltitude;

    const heading =
      headingRaw === null || Number.isNaN(headingRaw)
        ? null
        : normalizeHeading(quantize(headingRaw, 10));
    const speed =
      speedRaw === null || Number.isNaN(speedRaw) ? null : Math.max(0, quantize(speedRaw, 5));
    const altitude =
      altitudeRaw === null || Number.isNaN(altitudeRaw)
        ? null
        : Math.max(0, quantize(altitudeRaw, 1000));
    intentPreviewRef.current = {
      id: selectedInfo.id,
      heading,
      speed,
      altitude,
    };
  }, [
    selectedInfo,
    editHeading,
    editSpeed,
    editAltitude,
    instructionAircraftId,
    instructionHeading,
    instructionSpeed,
    instructionAltitude,
  ]);

  useEffect(() => {
    if (!instructionAircraftId) return;
    const exists = worldRef.current.aircraft.some((ac) => ac.id === instructionAircraftId);
    if (!exists) {
      setInstructionAircraftId(null);
    }
  }, [instructionAircraftId, snapshot]);

  useEffect(() => {
    if (!selectedInfo) {
      setEditHeading(null);
      setEditAltitude(null);
      setEditSpeed(null);
      setBaseEdits(null);
      return;
    }
    const heading = quantize(selectedInfo.targetHdg ?? selectedInfo.hdg, 10);
    const altitude = quantize(selectedInfo.assignedAlt ?? selectedInfo.alt, 1000);
    const speed = quantize(selectedInfo.targetGs ?? selectedInfo.gs, 5);
    setEditHeading(heading);
    setEditAltitude(altitude);
    setEditSpeed(speed);
    setBaseEdits({ heading, altitude, speed });
  }, [selectedInfo]);

  const formatAlt = (value: number) => `A${Math.round(value / 100).toString().padStart(3, "0")}`;
  const formatAssignedAlt = (value: number | null) =>
    value === null ? "A---" : formatAlt(value);

  const formatArrow = (current: number, assigned: number | null) => {
    if (assigned === null) return "→";
    if (assigned > current + 50) return "↑";
    if (assigned < current - 50) return "↓";
    return "→";
  };

  const adjustHeading = (delta: number) => {
    if (!selectedInfo) return;
    const base = editHeading ?? selectedInfo.hdg;
    const next = normalizeHeading(quantize(base, 10) + delta);
    setEditHeading(next);
  };

  const adjustAltitude = (delta: number) => {
    if (!selectedInfo) return;
    const base = editAltitude ?? selectedInfo.alt;
    const next = quantize(base, 1000) + delta;
    setEditAltitude(Math.max(0, next));
  };

  const adjustSpeed = (delta: number) => {
    if (!selectedInfo) return;
    const base = editSpeed ?? selectedInfo.gs;
    const next = quantize(base, 5) + delta;
    setEditSpeed(Math.max(0, next));
  };

  const applyEdits = () => {
    const world = worldRef.current;
    const selected = world.aircraft.find((ac) => ac.id === selectedId);
    if (!selected) return;

    const resolvedHeading =
      editHeading !== null && !Number.isNaN(editHeading)
        ? normalizeHeading(quantize(editHeading, 10))
        : normalizeHeading(quantize(selected.targetHdg ?? selected.hdg, 10));
    const resolvedAltitude =
      editAltitude !== null && !Number.isNaN(editAltitude)
        ? Math.max(0, quantize(editAltitude, 1000))
        : Math.max(0, quantize(selected.assignedAlt ?? selected.alt, 1000));
    const resolvedSpeed =
      editSpeed !== null && !Number.isNaN(editSpeed)
        ? Math.max(0, quantize(editSpeed, 5))
        : Math.max(0, quantize(selected.targetGs ?? selected.gs, 5));

    if (editHeading !== null && !Number.isNaN(editHeading)) {
      selected.targetHdg = resolvedHeading;
      selected.navMode = "vector";
      selected.ils = null;
    }
    if (editAltitude !== null && !Number.isNaN(editAltitude)) {
      selected.targetAlt = resolvedAltitude;
      selected.assignedAlt = resolvedAltitude;
    }
    if (editSpeed !== null && !Number.isNaN(editSpeed)) {
      selected.targetGs = resolvedSpeed;
    }

    setEditHeading(resolvedHeading);
    setEditAltitude(resolvedAltitude);
    setEditSpeed(resolvedSpeed);
    setBaseEdits({ heading: resolvedHeading, altitude: resolvedAltitude, speed: resolvedSpeed });
    setLog((prev) => [`${selected.callsign}: updated assignments`, ...prev].slice(0, 8));
  };

  const resetTraffic = () => {
    const world = worldRef.current;
    world.aircraft = [];
    world.spawn.nextIn = 1;
    setSelectedId(null);
    setBlockOffsets({});
    setLog((prev) => [`Traffic reset with new config`, ...prev].slice(0, 8));
  };

  const handleStartGame = () => {
    resetTraffic();
    setGameStarted(true);
    setConfigOpen(false);
  };

  const handleApplyConfig = () => {
    if (!gameStarted) {
      handleStartGame();
      return;
    }
    resetTraffic();
    setConfigOpen(false);
  };

  const undoEdits = () => {
    if (!baseEdits) return;
    setEditHeading(baseEdits.heading);
    setEditAltitude(baseEdits.altitude);
    setEditSpeed(baseEdits.speed);
  };

  const clearIls = () => {
    const world = worldRef.current;
    const selected = world.aircraft.find((ac) => ac.id === selectedId);
    if (!selected) return;
    const runwayId = selected.approach?.runwayId ?? activeRunwayId ?? null;
    if (!runwayId) {
      setLog((prev) => [`${selected.callsign}: select runway for ILS`, ...prev].slice(0, 8));
      return;
    }
    const ils = procedures.ils.find((item) => item.runwayId === runwayId);
    if (!ils) {
      setLog((prev) => [`${selected.callsign}: no ILS for ${runwayId}`, ...prev].slice(0, 8));
      return;
    }
    applyCommands(selected, [{ type: "app", runwayId }], world.runways, runwayId);
    selected.ils = { ...ils };
    selected.navMode = "vector";
    setLog((prev) => [`${selected.callsign}: cleared ILS ${runwayId}`, ...prev].slice(0, 8));
  };

  const directToFix = () => {
    const world = worldRef.current;
    const selected = world.aircraft.find((ac) => ac.id === selectedId);
    if (!selected) return;
    const fixId = directFix.trim().toUpperCase();
    const fix = procedures.fixes[fixId];
    if (!fix) {
      setLog((prev) => [`Unknown fix ${fixId}`, ...prev].slice(0, 8));
      return;
    }
    selected.targetHdg = bearingDeg(selected.pos, fix.pos);
    selected.navMode = "vector";
    selected.ils = null;
    selected.arrival = `DCT ${fixId}`;
    setDirectFix("");
    setLog((prev) => [`${selected.callsign}: direct ${fixId}`, ...prev].slice(0, 8));
  };

  const openInstructionModal = (aircraftId: string) => {
    const target = worldRef.current.aircraft.find((ac) => ac.id === aircraftId);
    if (!target) return;
    setSelectedId(aircraftId);
    setInstructionAircraftId(aircraftId);
    setInstructionHeading(
      Math.round(quantize(target.targetHdg ?? target.hdg, 10))
        .toString()
        .padStart(3, "0")
    );
    setInstructionAltitude(
      Math.round(quantize(target.assignedAlt ?? target.alt, 1000)).toString()
    );
    setInstructionSpeed(Math.round(quantize(target.targetGs ?? target.gs, 5)).toString());
    setInstructionApproachRunway(target.approach?.runwayId ?? "__none__");
    setInstructionArrival(target.starId ?? "__none__");
  };

  const closeInstructionModal = () => {
    setInstructionAircraftId(null);
    instructionDragRef.current = null;
  };

  const startInstructionDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    instructionDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: instructionModalPos.x,
      originY: instructionModalPos.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveInstructionDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = instructionDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setInstructionModalPos({
      x: Math.max(8, drag.originX + (event.clientX - drag.startX)),
      y: Math.max(8, drag.originY + (event.clientY - drag.startY)),
    });
  };

  const endInstructionDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = instructionDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    instructionDragRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const stepInstructionHeading = (delta: number) => {
    setInstructionHeading((prev) => {
      const base = Number(prev);
      const current = Number.isFinite(base) ? base : 0;
      const next = normalizeHeading(quantize(current + delta, 10));
      return `${Math.round(next)}`.padStart(3, "0");
    });
  };

  const stepInstructionAltitude = (delta: number) => {
    setInstructionAltitude((prev) => {
      const base = Number(prev);
      const current = Number.isFinite(base) ? base : 0;
      return Math.max(0, quantize(current + delta, 1000)).toString();
    });
  };

  const stepInstructionSpeed = (delta: number) => {
    setInstructionSpeed((prev) => {
      const base = Number(prev);
      const current = Number.isFinite(base) ? base : 0;
      return Math.max(0, quantize(current + delta, 5)).toString();
    });
  };

  const applyInstructionModal = () => {
    if (!instructionAircraftId) return;
    const world = worldRef.current;
    const target = world.aircraft.find((ac) => ac.id === instructionAircraftId);
    if (!target) {
      closeInstructionModal();
      return;
    }

    const heading = Number(instructionHeading);
    if (!Number.isNaN(heading)) {
      target.targetHdg = normalizeHeading(quantize(heading, 10));
      target.navMode = "vector";
      target.ils = null;
    }

    const altitude = Number(instructionAltitude);
    if (!Number.isNaN(altitude)) {
      const qAlt = Math.max(0, quantize(altitude, 1000));
      target.targetAlt = qAlt;
      target.assignedAlt = qAlt;
    }

    const speed = Number(instructionSpeed);
    if (!Number.isNaN(speed)) {
      target.targetGs = Math.max(0, quantize(speed, 5));
    }

    if (instructionArrival === "__none__") {
      target.arrival = null;
      target.starId = null;
      target.starIndex = 0;
      if (target.navMode === "star") {
        target.navMode = "vector";
      }
    } else {
      const assignedStar = procedures.stars.find((star) => star.id === instructionArrival);
      target.arrival = assignedStar?.label ?? instructionArrival;
      target.starId = instructionArrival;
      target.starIndex = 0;
      if (!target.ils) {
        target.navMode = "star";
      }
    }

    if (instructionApproachRunway === "__none__") {
      if (target.approach) {
        target.approach = null;
      }
      target.ils = null;
      if (target.navMode === "approach") {
        target.navMode = target.starId ? "star" : "vector";
      }
    } else {
      applyCommands(
        target,
        [{ type: "app", runwayId: instructionApproachRunway }],
        world.runways,
        instructionApproachRunway
      );
    }

    setLog((prev) => [`${target.callsign}: instruction set updated`, ...prev].slice(0, 8));
    closeInstructionModal();
  };

  return (
    <div className="app" style={{ "--topbar-height": `${topbarHeight}px` } as CSSProperties}>
      <TopSystemBar
        stripState={topStripBase}
        rows={aircraftRows}
        selectedCallsign={selectedInfo?.callsign ?? null}
        onToggle={handleTopbarToggle}
        onHeightChange={setTopbarHeight}
        controlPanel={
          <TopControlPanel
            runways={runways}
            activeRunwayId={activeRunwayId}
            onRunwayChange={setActiveRunwayId}
            starVisibility={starVisibility}
            onToggleStarVisibility={(runwayId, next) =>
              setStarVisibility((prev) => ({ ...prev, [runwayId]: next }))
            }
            selectedCallsign={selectedInfo?.callsign ?? null}
            editHeading={editHeading}
            editAltitude={editAltitude}
            editSpeed={editSpeed}
            onAdjustHeading={adjustHeading}
            onAdjustAltitude={adjustAltitude}
            onAdjustSpeed={adjustSpeed}
            onEditHeadingChange={setEditHeading}
            onEditAltitudeChange={setEditAltitude}
            onEditSpeedChange={setEditSpeed}
            onSaveEdits={applyEdits}
            onUndoEdits={undoEdits}
            onClearIls={clearIls}
            directFix={directFix}
            onDirectFixChange={setDirectFix}
            onDirectGo={directToFix}
            measureEnabled={measureEnabled}
            onToggleMeasure={() => setMeasureEnabled((prev) => !prev)}
            isListening={isListening}
            onStartVoice={() => void startListening()}
            onStopVoice={() => void stopListening()}
            voiceText={voiceText}
            voiceError={voiceError}
            command={command}
            commandPlaceholder={selectedInfo ? `Command ${selectedInfo.callsign}` : "Select aircraft"}
            onCommandChange={setCommand}
            onCommandSubmit={handleSubmit}
            log={log}
          />
        }
      />
      <div className="radar-shell">
        <canvas ref={canvasRef} className="radar-canvas" />
        <div className="aws-panel">
          <div className="aws-title">AWS NZAA</div>
          <div className="aws-meta">
            {gameConfig.weatherMode === "real" ? "Real Weather" : "Default Weather"}
          </div>
          <div className="aws-metar">{weatherSummary}</div>
        </div>
        <div className="data-layer">
          <svg
            className="data-lines"
            viewBox={`0 0 ${viewRef.current.size.width} ${viewRef.current.size.height}`}
            preserveAspectRatio="none"
          >
            {snapshot.map((item) => {
              const view = viewRef.current;
              const screen = worldToScreen(item.pos, view);
              const offset = blockOffsets[item.id] ?? { x: 14, y: -14 };
              const end = {
                x: screen.x + offset.x + 4,
                y: screen.y + offset.y + 10,
              };
              const inAirspace = distanceNm(item.pos, { x: 0, y: 0 }) <= view.rangeNm;
              return (
                <line
                  key={`line-${item.id}`}
                  x1={screen.x}
                  y1={screen.y}
                  x2={end.x}
                  y2={end.y}
                  stroke={inAirspace ? "rgba(107, 255, 122, 0.6)" : "rgba(220, 230, 245, 0.5)"}
                  strokeWidth={1}
                />
              );
            })}
          </svg>
          {snapshot.map((item) => {
            const view = viewRef.current;
            const screen = worldToScreen(item.pos, view);
            const offset = blockOffsets[item.id] ?? { x: 14, y: -14 };
            const left = screen.x + offset.x;
            const top = screen.y + offset.y;
            const assigned = item.assignedAlt ?? null;
            const arrival =
              item.type === "arrival"
                ? item.arrival ?? (activeRunwayId ? `${activeRunwayId} STAR` : "ARR")
                : "DEP";
            const approach = item.approach ? `ILS ${item.approach}` : "—";
            const isSelected = item.id === selectedId;
            const inAirspace = distanceNm(item.pos, { x: 0, y: 0 }) <= view.rangeNm;
            return (
              <div
                key={`block-${item.id}`}
                className={`data-block ${isSelected ? "selected" : ""} ${
                  inAirspace ? "airspace" : "outside"
                }`}
                style={{ left, top }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  event.preventDefault();
                  dragRef.current = {
                    id: item.id,
                    start: { x: event.clientX, y: event.clientY },
                    origin: offset,
                  };
                  setSelectedId(item.id);
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setSelectedId(item.id);
                  setContextMenu({
                    aircraftId: item.id,
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
              >
                <div className="data-row">
                  {item.callsign}   {item.wake}   {item.aircraftType}   {item.gs}
                </div>
                <div className="data-row">
                  {formatAlt(item.alt)} {formatArrow(item.alt, assigned)} {formatAssignedAlt(assigned)}
                </div>
                <div className="data-row">
                  {item.destination}   {arrival}   {approach}
                </div>
              </div>
            );
          })}
        </div>
        <div className="radar-overlay">
          <div>
            Status: {gameStarted ? "Live" : "Paused"} · {gameConfig.difficulty} ·{" "}
            {gameConfig.trafficMode}
          </div>
          <div>Conflicts: {conflictCount}</div>
          <div>Drag to pan, scroll to zoom</div>
          <div>Active RWY: {activeRunwayId ?? "—"}</div>
          <div>
            Zoom: {viewRef.current.zoom.toFixed(2)}x · Range: {viewRef.current.rangeNm} NM
          </div>
        </div>
      </div>
      {contextMenu && (
        <div
          className="ac-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="ac-context-item"
            onClick={() => {
              setSelectedId(contextMenu.aircraftId);
              setMeasureEnabled(true);
              setContextMenu(null);
            }}
          >
            Measure
          </button>
          <button
            type="button"
            className="ac-context-item"
            onClick={() => {
              openInstructionModal(contextMenu.aircraftId);
              setContextMenu(null);
            }}
          >
            Instructions
          </button>
          <button
            type="button"
            className="ac-context-item"
            onClick={() => {
              setContextMenu(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {instructionAircraft && (
        <div
          className="instruction-modal"
          style={{ left: instructionModalPos.x, top: instructionModalPos.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div
            className="instruction-header"
            onPointerDown={startInstructionDrag}
            onPointerMove={moveInstructionDrag}
            onPointerUp={endInstructionDrag}
            onPointerCancel={endInstructionDrag}
          >
            <div className="instruction-title">Instructions · {instructionAircraft.callsign}</div>
            <button
              type="button"
              className="ghost instruction-close"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={closeInstructionModal}
            >
              x
            </button>
          </div>
          <div className="instruction-grid">
            <label>
              Heading
              <div className="instruction-stepper">
                <button type="button" className="step-btn" onClick={() => stepInstructionHeading(-10)}>
                  -
                </button>
                <input
                  className="instruction-value"
                  type="number"
                  step={10}
                  value={instructionHeading}
                  onChange={(event) => setInstructionHeading(event.target.value)}
                />
                <button type="button" className="step-btn" onClick={() => stepInstructionHeading(10)}>
                  +
                </button>
              </div>
            </label>
            <label>
              Altitude
              <div className="instruction-stepper">
                <button type="button" className="step-btn" onClick={() => stepInstructionAltitude(-1000)}>
                  -
                </button>
                <input
                  className="instruction-value"
                  type="number"
                  step={1000}
                  value={instructionAltitude}
                  onChange={(event) => setInstructionAltitude(event.target.value)}
                />
                <button type="button" className="step-btn" onClick={() => stepInstructionAltitude(1000)}>
                  +
                </button>
              </div>
            </label>
            <label>
              Speed
              <div className="instruction-stepper">
                <button type="button" className="step-btn" onClick={() => stepInstructionSpeed(-5)}>
                  -
                </button>
                <input
                  className="instruction-value"
                  type="number"
                  step={5}
                  value={instructionSpeed}
                  onChange={(event) => setInstructionSpeed(event.target.value)}
                />
                <button type="button" className="step-btn" onClick={() => stepInstructionSpeed(5)}>
                  +
                </button>
              </div>
            </label>
            <label>
              Approach
              <select
                value={instructionApproachRunway}
                onChange={(event) => setInstructionApproachRunway(event.target.value)}
              >
                <option value="__none__">None</option>
                {runways.map((runway) => (
                  <option key={`app-${runway.id}`} value={runway.id}>
                    ILS {runway.id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Arrival
              <select
                value={instructionArrival}
                onChange={(event) => setInstructionArrival(event.target.value)}
              >
                <option value="__none__">None</option>
                {arrivalOptions.map((option) => (
                  <option key={`arr-${option.value}`} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="instruction-actions">
            <button type="button" className="ghost" onClick={closeInstructionModal}>
              Cancel
            </button>
            <button type="button" className="primary" onClick={applyInstructionModal}>
              Apply
            </button>
          </div>
        </div>
      )}
      {configOpen && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (gameStarted) setConfigOpen(false);
          }}
        >
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="modal-title">Game Options</div>
                <div className="modal-subtitle">
                  Configure traffic flow, difficulty, and weather before the session starts.
                </div>
              </div>
              {gameStarted && (
                <button type="button" className="modal-close" onClick={() => setConfigOpen(false)}>
                  Close
                </button>
              )}
            </div>

            <div className="section config-panel">
              <div className="config-row">
                <div className="config-header">
                  <div className="config-label">Difficulty</div>
                  <div className="config-sub">Traffic density and spawn tempo.</div>
                </div>
                <div className="segmented">
                  {(["easy", "normal", "hard"] as const).map((level) => (
                    <button
                      key={level}
                      type="button"
                      className={gameConfig.difficulty === level ? "active" : ""}
                      onClick={() => setGameConfig((prev) => ({ ...prev, difficulty: level }))}
                    >
                      {level === "normal" ? "Standard" : level}
                    </button>
                  ))}
                </div>
              </div>

              <div className="config-row">
                <div className="config-header">
                  <div className="config-label">Traffic Mode</div>
                  <div className="config-sub">Arrivals, departures, or mixed flow.</div>
                </div>
                <div className="segmented">
                  {(["mixed", "arrivals", "departures"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={gameConfig.trafficMode === mode ? "active" : ""}
                      onClick={() => setGameConfig((prev) => ({ ...prev, trafficMode: mode }))}
                    >
                      {mode === "mixed" ? "Mixed" : mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="config-row">
                <div className="config-header">
                  <div className="config-label">Weather</div>
                  <div className="config-sub">Default clear or manual METAR.</div>
                </div>
                <div className="segmented segmented-two">
                  {(["default", "real"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={gameConfig.weatherMode === mode ? "active" : ""}
                      onClick={() => setGameConfig((prev) => ({ ...prev, weatherMode: mode }))}
                    >
                      {mode === "default" ? "Default" : "Real"}
                    </button>
                  ))}
                </div>
                {gameConfig.weatherMode === "real" && (
                  <div className="config-inline">
                    <input
                      className="config-input"
                      type="text"
                      value={gameConfig.metar}
                      placeholder="Paste NZAA METAR..."
                      onChange={(event) =>
                        setGameConfig((prev) => ({ ...prev, metar: event.target.value }))
                      }
                    />
                    <div className="config-sub">Manual METAR only. No external fetch.</div>
                  </div>
                )}
              </div>
            </div>

            {!gameStarted && (
              <div className="modal-note">
                Traffic remains paused until you press Start Game.
              </div>
            )}

            <div className="modal-actions">
              {gameStarted ? (
                <>
                  <button type="button" className="ghost" onClick={() => setConfigOpen(false)}>
                    Close
                  </button>
                  <button type="button" className="primary" onClick={handleApplyConfig}>
                    Apply & Restart
                  </button>
                </>
              ) : (
                <button type="button" className="primary" onClick={handleStartGame}>
                  Start Game
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
