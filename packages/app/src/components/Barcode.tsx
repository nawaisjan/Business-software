import * as React from "react";
import JsBarcode from "jsbarcode";

/**
 * A Code 128 barcode as SVG (item labels, bills). It scales with CSS like an image, so a bill can
 * size it to its paper. Draws nothing for text Code 128 can't hold (e.g. Urdu letters).
 */
export function Barcode({
  value,
  className,
  ...options
}: { value: string; className?: string } & Pick<JsBarcode.Options, "width" | "height" | "displayValue" | "fontSize" | "margin">) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [valid, setValid] = React.useState(true);
  const optionsKey = JSON.stringify(options);

  React.useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    try {
      JsBarcode(svg, value, { format: "CODE128", ...options });
      // A viewBox makes CSS widths scale the bars instead of cutting them off.
      svg.setAttribute("viewBox", `0 0 ${svg.getAttribute("width")} ${svg.getAttribute("height")}`.replace(/px/g, ""));
      setValid(true);
    } catch {
      setValid(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- options compared by value
  }, [value, optionsKey]);

  return <svg ref={svgRef} role="img" aria-label={value} className={className} style={valid ? undefined : { display: "none" }} />;
}
