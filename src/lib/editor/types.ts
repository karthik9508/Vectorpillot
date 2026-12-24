/**
 * Core data model for the VectorPilot canvas.
 *
 * Coordinates are expressed in "world" space: the artboard starts at (0, 0)
 * and is `artboard.width` × `artboard.height` units. The viewport maps world
 * coordinates to screen pixels with a zoom factor and a pan offset.
 */

export type Tool =
  | "select"
  | "hand"
  | "rect"
  | "ellipse"
  | "line"
  | "polygon"
  | "star"
  | "pen"
  | "pencil"
  | "text"
  | "barcode"
  | "qr";

/** Tools that create a shape with a single drag gesture. */
export type DragTool = "rect" | "ellipse" | "line" | "polygon" | "star";

export type ShapeType =
  | "rect"
  | "ellipse"
  | "line"
  | "path"
  | "image"
  | "text"
  | "barcode"
  | "qr";

export type BarcodeFormat =
  | "code128"
  | "code39"
  | "ean13"
  | "ean8"
  | "upca"
  | "itf";

export type QrErrorCorrection = "L" | "M" | "Q" | "H";

export type QrModuleShape = "square" | "rounded" | "dots";

export type TextAlign = "left" | "center" | "right";
export type FontSlant = "normal" | "italic";
/**
 * Artistic text is Corel-style point text: its box hugs the typed lines and
 * grows as you type. Paragraph text wraps inside the fixed frame `width`.
 */
export type TextMode = "artistic" | "paragraph";

export type Point = {
  x: number;
  y: number;
};

export type Bounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Viewport = {
  zoom: number;
  x: number;
  y: number;
};

export type Artboard = {
  width: number;
  height: number;
  background: string;
};

/**
 * A page in a multi-page document. Shapes and groups are page-local; the
 * editor store mirrors the active page at the top level for existing tools.
 */
export type Page = {
  id: string;
  name: string;
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
};

/**
 * A named group. Membership lives on each shape as `groupId`, so the shape
 * array stays flat and every renderer can keep iterating in z-order.
 */
export type Group = {
  id: string;
  name: string;
};

type BaseShape = {
  id: string;
  type: ShapeType;
  name: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  visible: boolean;
  /** Optional group membership; `groups` holds the display name. */
  groupId?: string;
};

export type RectShape = BaseShape & {
  type: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
};

export type EllipseShape = BaseShape & {
  type: "ellipse";
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LineShape = BaseShape & {
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

/**
 * One anchor of a pen/pencil path. Control points are optional and stored in
 * absolute world coordinates; missing controls mean a straight segment.
 */
export type PathNode = {
  x: number;
  y: number;
  /** Incoming Bézier control point. */
  inX?: number;
  inY?: number;
  /** Outgoing Bézier control point. */
  outX?: number;
  outY?: number;
};

export type PathShape = BaseShape & {
  type: "path";
  nodes: PathNode[];
  closed: boolean;
  /**
   * Optional inner contour loops (cut-outs) rendered with the even-odd fill
   * rule alongside `nodes`. Used by traced images with transparent holes.
   */
  holes?: PathNode[][];
};

export type ImageShape = BaseShape & {
  type: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  /** Self-contained `data:image/...` URL, so documents save as one file. */
  src: string;
  /** Intrinsic pixel dimensions, useful for display and future presets. */
  naturalWidth: number;
  naturalHeight: number;
};

/**
 * A text layer. Artistic layers (the default for new text) measure their box
 * from the typed lines, with line breaks only at Enter. Paragraph layers wrap
 * at `width`; either way the height is derived from the lines and line height.
 */
export type TextShape = BaseShape & {
  type: "text";
  x: number;
  y: number;
  /** Wrap width for paragraph text; artistic text measures its own width. */
  width: number;
  mode: TextMode;
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: FontSlant;
  align: TextAlign;
  /** Multiplier applied to the font size for each line. */
  lineHeight: number;
};

/**
 * A generated 1D barcode layer. `fill` is the bar colour, `background` the
 * light area behind it, and the value/format are stored as editable data so
 * the code is re-encoded whenever the content or format changes.
 */
export type BarcodeShape = BaseShape & {
  type: "barcode";
  x: number;
  y: number;
  width: number;
  height: number;
  data: string;
  format: BarcodeFormat;
  showText: boolean;
  /** Caption size in world units when `showText` is enabled. */
  fontSize: number;
  background: string;
  /** Light margin around the bars, measured in modules. */
  quietZone: number;
};

/** A generated QR code layer, rendered as vector modules. */
export type QrCodeShape = BaseShape & {
  type: "qr";
  x: number;
  y: number;
  width: number;
  height: number;
  data: string;
  errorCorrection: QrErrorCorrection;
  moduleShape: QrModuleShape;
  background: string;
  /** Light margin around the symbol, measured in modules. */
  quietZone: number;
};

export type Shape =
  | RectShape
  | EllipseShape
  | LineShape
  | PathShape
  | ImageShape
  | TextShape
  | BarcodeShape
  | QrCodeShape;

/** A partial update applied to any shape. */
export type ShapePatch = Partial<{
  name: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  visible: boolean;
  radius: number;
  x: number;
  y: number;
  width: number;
  height: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  nodes: PathNode[];
  holes?: PathNode[][];
  closed: boolean;
  mode: TextMode;
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: FontSlant;
  align: TextAlign;
  lineHeight: number;
  data: string;
  format: BarcodeFormat;
  errorCorrection: QrErrorCorrection;
  moduleShape: QrModuleShape;
  showText: boolean;
  background: string;
  quietZone: number;
}>;

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export type DocumentSnapshot = {
  shapes: Shape[];
  groups: Group[];
  /** Page size is part of the document, so setup changes can be undone. */
  artboard: Artboard;
  pages: Page[];
  activePageId: string;
};
