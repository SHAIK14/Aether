import { HIT_PX } from "../geometry";
import { registerTool } from "../registry";

registerTool({
  id: "text",
  name: "Text",
  group: "annotation",
  icon: "M6 6 V5 H18 V6 M12 5 V19 M9.5 19 H14.5",
  anchors: 1,
  defaultStyle: { text: "Note", fontSize: 13 },
  draw: ({ ctx }, [a], d) => {
    ctx.save();
    ctx.font = `${d.style.fontSize ?? 13}px system-ui, sans-serif`;
    ctx.fillStyle = d.style.color;
    ctx.textBaseline = "middle";
    ctx.fillText(d.style.text || "Note", a.x, a.y);
    ctx.restore();
  },
  hit: ([a], p, d) => {
    const size = d.style.fontSize ?? 13;
    const w = Math.max(30, (d.style.text || "Note").length * size * 0.6);
    return p.x >= a.x - HIT_PX && p.x <= a.x + w && Math.abs(p.y - a.y) <= size;
  },
});

registerTool({
  id: "flag",
  name: "Flag mark",
  group: "annotation",
  icon: "M6 21 V4 M6 4.5 H17.5 L15 8.5 L17.5 12.5 H6",
  anchors: 1,
  draw: ({ ctx }, [a]) => {
    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x, a.y - 22);
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y - 22);
    ctx.lineTo(a.x + 12, a.y - 18);
    ctx.lineTo(a.x, a.y - 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  },
  hit: ([a], p) => Math.abs(p.x - a.x - 4) <= 10 && p.y <= a.y + HIT_PX && p.y >= a.y - 24,
});
