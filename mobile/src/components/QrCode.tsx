/** A QR code drawn with SVG (no native part): dark squares on a light card. */
import qrcode from "qrcode-generator";
import { memo, useMemo } from "react";
import Svg, { Path, Rect } from "react-native-svg";

export const QrCode = memo(function QrCode({ value, size, color = "#1B1A17", background = "#FFFFFF" }: { value: string; size: number; color?: string; background?: string }) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
    return { path: d, count: n };
  }, [value]);
  const quiet = 2;
  const box = count + quiet * 2;
  return (
    <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${box} ${box}`}>
      <Rect x={-quiet} y={-quiet} width={box} height={box} fill={background} />
      <Path d={path} fill={color} />
    </Svg>
  );
});
