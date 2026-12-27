/** Blocks of [x, y, w, h, colour] on a small grid, scaled up with hard edges. */
export default function PixelSprite({ blocks, size, className, label }) {
  return (
    <svg className={className} viewBox={`0 0 ${size[0]} ${size[1]}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      {blocks.map(([x, y, w, h, fill], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />)}
    </svg>
  );
}
