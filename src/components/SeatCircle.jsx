import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@streamuilib/react";
import { ROLES, TEAMS, TEAM_COLORS } from "../data/roles.js";
import { alignmentOf, isEvil, isGood } from "../state/logic.js";

/**
 * Ronda de jugadores en círculo con drag & drop (mouse y táctil).
 * Arrastrar un asiento sobre otro los intercambia (o inserta, según moveMode).
 * Un toque sin arrastrar llama a onSeatClick.
 */
export default function SeatCircle({
  state,
  onSeatClick,
  onMove,
  moveMode = "swap",
  showRoles = true,
  colorByTeam = false,
  highlight = [],
  selected = {},
  marks = {},
  picking = false,
  draggable = true,
  children,
}) {
  const players = state.players;
  const box = useRef(null);
  const [size, setSize] = useState(500);
  const [height, setHeight] = useState(400);
  const [drag, setDrag] = useState(null); // {id, x, y, over}
  const start = useRef(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      setSize(e.contentRect.width);
      setHeight(e.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);


  const n = Math.max(players.length, 1);

  const radiusX = size * 0.45;
  const radiusY = height * 0.35;
  const centerX = size / 2 - 50;
  const centerY = height / 2 - 40;

  const token = Math.max(
    56,
    Math.min(124, ((2 * Math.PI * radiusX) / n) * 0.74, size * 0.24)
  );

  const centerOf = (i) => {
  const gap = Math.PI / 3.5;
  const startAngle = Math.PI / 2 + gap / 2;
  const totalAngle = 2 * Math.PI - gap;

  // Distribuir desde un extremo del hueco hasta el otro.
  const a = n === 1
    ? 3 * Math.PI / 2
    : startAngle + (i * totalAngle) / (n - 1);

  return {
    x: centerX + radiusX * Math.cos(a),
    y: centerY + radiusY * Math.sin(a),
  };
};

const leftIndex = players.reduce(
  (bestIndex, _, i) =>
    centerOf(i).x < centerOf(bestIndex).x ? i : bestIndex,
  0
);

const rightIndex = players.reduce(
  (bestIndex, _, i) =>
    centerOf(i).x > centerOf(bestIndex).x ? i : bestIndex,
  0
);

const topIndices = new Set(
  [...players.keys()]
    .sort((a, b) => centerOf(a).y - centerOf(b).y)
    .slice(0, n % 2 === 0 ? 2 : 1)
);

const extremeIndices = new Set(
  [...topIndices]
    .flatMap(i => [i - 1, i + 1])
    .filter(i => i >= 0 && i < n && !topIndices.has(i))
);


  const local = (e) => {
    const r = box.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const findOver = (pt, selfId) => {
    let best = null;
    let bestD = token * 0.75;
    players.forEach((p, i) => {
      if (p.id === selfId) return;
      const c = centerOf(i);
      const d = Math.hypot(c.x - pt.x, c.y - pt.y);
      if (d < bestD) {
        bestD = d;
        best = p.id;
      }
    });
    return best;
  };

  const onPointerDown = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    start.current = { id, ...local(e), pointerId: e.pointerId, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const st = start.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const pt = local(e);
    if (!st.moved && Math.hypot(pt.x - st.x, pt.y - st.y) > 8) {
      if (!draggable || picking) return;
      st.moved = true;
    }
    if (st.moved) setDrag({ id: st.id, ...pt, over: findOver(pt, st.id) });
  };
  const onPointerUp = (e) => {
    const st = start.current;
    if (!st || st.pointerId !== e.pointerId) return;
    start.current = null;
    if (st.moved) {
      const over = findOver(local(e), st.id);
      if (over) onMove?.(st.id, over);
      setDrag(null);
    } else {
      onSeatClick?.(st.id);
    }
  };
  const onPointerCancel = () => {
    start.current = null;
    setDrag(null);
  };

  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onPointerCancel();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  return (
    <div ref={box} className="relative mx-auto aspect-[5/4] w-full max-w-none select-none">
      {/* aro */}
      <div
        className="pointer-events-none absolute rounded-full border border-dashed border-ink/25"
        style={{
                left: centerX - radiusX,
                top: centerY - radiusY,
                width: radiusX * 2,
                height: radiusY * 2,
              }}
      />

      {/* moderador */}
      <div
        className="absolute flex items-center justify-center border border-ink bg-green-400 px-7 py-3 text-lg font-bold text-black shadow-brutal-sm"
        style={{
                left: centerX,
                top: centerY + radiusY + 28,
                transform: "translateX(-50%)",
                borderRadius: 8,
              }}
      >
        MODERADOR
      </div>

      {/* centro */}
      <div
        className="absolute flex flex-col items-center justify-center text-center"
        style={{
                left: centerX - radiusX + token * 0.62,
                top: centerY - radiusY + token * 0.62,
                width: Math.max(0, radiusX * 2 - token * 1.24),
                height: Math.max(0, radiusY * 2 - token * 1.24),
              }}
      >
        {children}
      </div>

      {players.map((p, i) => {
        const dragging = drag?.id === p.id;
        const c = dragging ? { x: drag.x, y: drag.y } : centerOf(i);
        const role = p.role ? ROLES[p.role] : null;
        const good = isGood(p);
        const evil = isEvil(p);
        const roleTeam = role ? TEAMS[role.team] : null;
        const roleAlignment = roleTeam ? (roleTeam.good ? "bien" : "mal") : null;
        const changedAlignment = colorByTeam && showRoles && roleTeam && alignmentOf(p) !== roleAlignment;
        const innerColor = roleTeam?.color;
        const isOver = drag?.over === p.id;
        const isExtreme = extremeIndices.has(i);
        const isTop = topIndices.has(i);
        const isSide = i === leftIndex || i === rightIndex;
        const sel = selected[p.id];
        const hl = highlight.includes(p.id);
        return (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            aria-label={`${p.name}${role && showRoles ? `, ${role.name}` : ""}${p.alive ? "" : ", muerto"}`}
            onPointerDown={(e) => onPointerDown(e, p.id)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSeatClick?.(p.id))}
            className={cn(
              "seat-token isolate absolute flex flex-col items-center justify-center gap-0.5 border border-ink px-1 text-center shadow-brutal-sm outline-none",
              "transition-[box-shadow,transform,background-color] duration-150 focus-visible:ring-4 focus-visible:ring-blue",
              picking ? "cursor-crosshair" : draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
              showRoles && good === true && "bg-blue-soft",
              showRoles && evil && "bg-pink-soft",
              (!showRoles || !role) && "bg-paper-raised",
              !p.alive && !changedAlignment && "bg-paper-sunken!",
              !p.alive && "opacity-70",
              dragging && "z-50 scale-110 shadow-brutal-lg",
              isOver && "ring-4 ring-lime",
              hl && "ring-13 ring-lime", 
              sel && "ring-7 ring-green-300 ring-offset-1 ring-offset-black",
            )}
            style={{
              left: c.x - (token * 1.5) / 2,
              top: c.y - token / 2,
              width: token * 1.5,
              height: token * 0.75,
              borderRadius: 10,
              zIndex: i === 0 ? 2 : i === 1 ? 1 : undefined,
              transition: dragging ? "none" : undefined,
              backgroundColor:
                changedAlignment ? TEAM_COLORS[alignmentOf(p)] : colorByTeam && showRoles && role && p.alive
                  ? TEAMS[role.team].color
                  : undefined,
            }}
          >
            {changedAlignment && <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 m-auto rounded-md" style={{ width: "80%", height: "72%", backgroundColor: innerColor }} />}
            {state.phase !== "game" && (
              <span className="absolute -top-2.5 -left-2.5 grid size-6 place-items-center rounded-full border border-ink bg-paper-raised text-[11px] font-bold">
                {i + 1}
              </span>
            )}
            {showRoles && role && (
              <span className="leading-none" style={{ fontSize: token * 0.26 }} aria-hidden>
                {p.alive ? role.icon : "💀"}
              </span>
            )}
            {!showRoles && !p.alive && (
              <span style={{ fontSize: token * 0.24 }} aria-hidden>
                💀
              </span>
            )}
            <span
              className={cn(
                "w-full truncate font-bold leading-tight",
                !p.alive && "line-through",
                colorByTeam && role?.team === "forastero" && (p.alive ? "text-black" : "text-white")
              )}
              style={{ fontSize: Math.max(11, token * 0.15) }}
            >
              {p.name}
            </span>
            {showRoles && role && (
              <span
                className={cn(
                  "w-full truncate leading-tight",
                  colorByTeam && role.team === "forastero" ? (p.alive ? "text-black" : "text-white") : "text-white"
                )}
                style={{ fontSize: Math.max(9, token * 0.11) }}
              >
                {role.name}
                {p.role === "borracho" && p.drunkAs ? ` (${ROLES[p.drunkAs].name})` : ""}
              </span>
            )}
            <StatusRow
              p={p}
              state={state}
              showRoles={showRoles}
              extra={marks[p.id]}
              size={token}
              inwardX={centerX - c.x}
              inwardY={centerY - c.y}
              isExtreme={isExtreme}
              isTop={isTop}
              isSide={isSide}
            />
          </div>
        );
      })}
    </div>
  );
}


function StatusRow({ p, state, showRoles, extra = [], size, inwardX, inwardY, isExtreme, isTop, isSide  }) {
  const items = [];

  if (showRoles) {
    if (p.poisoned) items.push(["🧪", "Envenenado"]);
    if (p.role === "borracho") items.push(["🍺", "Borracho"]);

    if (state.redHerring && state.redHerring === p.role) {
      items.push(["🔮", "Falso positivo de la Adivina"]);
    }

    if (state.redHerringPlayer === p.id) {
      items.push(["🔮", "Falso positivo manual de la Adivina"]);
    }
  }  

  for (const e of extra) items.push(e);
  if (!items.length) return null;

  const horizontal = inwardX >= 0 ? "right" : "left";
  const vertical = inwardY >= 0 ? "bottom" : "top";

  return (
    <span
  className="absolute flex gap-0.5"
  style={{
    ...(isTop
      ? { left: "50%", top: "100%" }
      : isSide
        ? { [horizontal]: 0, top: "50%" }
        : { [vertical]: 0, [horizontal]: 0 }),

    transform: isTop
  ? "translate(-50%, -10%)"
  : isSide
    ? `translate(${inwardX >= 0 ? (horizontal === "left" ? "-10%" : "50%") : "-50%"}, -50%)`
    : isExtreme
      ? `translate(${horizontal === "left" ? "-30%" : "30%"}, ${vertical === "top" ? "-10%" : "85%"})`
      : inwardX >= 0
        ? `translate(${horizontal === "left" ? "-10%" : "50%"}, ${vertical === "top" ? "-10%" : "10%"})`
        : `translate(-50%, ${vertical === "top" ? "-20%" : "20%"})`,
  }}
  >
      {items.map(([icon, title], k) => (
        <span
          key={k}
          title={title}
          className="grid place-items-center rounded-full border border-ink bg-paper-raised"
          style={{
            width: Math.max(36, size * 0.38),
            height: Math.max(36, size * 0.38),
            fontSize: Math.max(20, size * 0.22),
          }}
        >
          {icon}
        </span>
      ))}
    </span>
  );
}

