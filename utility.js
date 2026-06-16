/**
 * Converts an RGB color value to HSB. Conversion formula
 * adapted from http://en.wikipedia.org/wiki/HSL_color_space.
 * Assumes r, g, and b are contained in the set [0, 255] and
 * returns h, s, and b in the set [0, 360], [0, 100], [0, 100] respectively.
 *
 * @param   {number}  r       The red color value
 * @param   {number}  g       The green color value
 * @param   {number}  b       The blue color value
 * @return  {Array<number>}   The HSB representation [h, s, b]
 */
function rgbToHsb(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;

    let max = Math.max(r, g, b);
    let min = Math.min(r, g, b);
    let h, s, v = max; // v is brightness/value

    let d = max - min;
    s = max === 0 ? 0 : d / max; // s is saturation

    if (max === min) {
        h = 0; // achromatic
    } else {
        switch (max) {
            case r:
                h = (g - b) / d + (g < b ? 6 : 0);
                break;
            case g:
                h = (b - r) / d + 2;
                break;
            case b:
                h = (r - g) / d + 4;
                break;
        }
        h /= 6;
    }

    // Convert hsb to the desired ranges: h (0-360), s (0-100), b (0-100)
    return [h * 360, s * 100, v * 100];
}

/**
 * Retrieves a CSS variable value, assumes it's an RGB string (e.g., "255 0 0"),
 * and converts it to HSB values based on the desired HSB ranges.
 * @param {string} name The name of the CSS variable (e.g., '--color-text-main').
 * @returns {Array<number>} An array [H, S, B] representing the color in HSB.
 */
function getCSSVariable(name) {
    const rootStyles = getComputedStyle(document.documentElement);
    let cssValue = rootStyles.getPropertyValue(name).trim();

    let rgbValues;
    if (cssValue.startsWith('rgb(')) {
        rgbValues = cssValue.substring(4, cssValue.length - 1).split(',').map(Number);
    } else {
        rgbValues = cssValue.split(" ").map(Number);
    }

    // Convert RGB to HSB using the custom function
    return rgbToHsb(rgbValues[0], rgbValues[1], rgbValues[2]);
}




/**
 * Calculates the greatest common divisor (GCD) of two numbers.
 * @param {number} a
 * @param {number} b
 * @returns {number} The GCD.
 */
function gcd(a, b) {
    return b === 0 ? a : gcd(b, a % b);
}

/**
 * Calculates the simplified aspect ratio of a width and height.
 * @param {number} width
 * @param {number} height
 * @returns {Array<number>} An array containing the simplified width and height.
 */
function calculateAspectRatio(width, height) {
    if (width <= 0 || height <= 0) {
        console.error("Invalid dimensions for aspect ratio calculation:", width, height);
        return [0, 0];
    }
    const commonDivisor = gcd(width, height);
    const simplifiedWidth = width / commonDivisor;
    const simplifiedHeight = height / commonDivisor;
    return [simplifiedWidth, simplifiedHeight];
}

/**
 * Draws a cross shape.
 * @param {number} x The x-coordinate of the center of the cross.
 * @param {number} y The y-coordinate of the center of the cross.
 * @param {number} armWidth The width of the arms of the cross.
 * @param {number} armLength The length of the arms of the cross.
 * @param {number} angleDegrees The angle to rotate the cross.
 * @param {boolean} minus If true, only one rectangle is drawn, creating a minus sign.
 */
function drawCross(x, y, armWidth, armLength, angleDegrees, minus = false) {
    push(); // Start a new drawing state
    translate(x, y); // Move the origin to the center of the cross
    rotate(angleDegrees); // Rotate by the specified angle
    rectMode(CENTER); // Draw rectangles from their center
    rect(0, 0, armWidth, armLength);
    if (!minus) {
        rect(0, 0, armLength, armWidth);
    }
    pop(); // Restore original drawing state
}

/**
 * Calculates the square of the distance between two points.
 * @param {number} x1 The x-coordinate of the first point.
 * @param {number} y1 The y-coordinate of the first point.
 * @param {number} x2 The x-coordinate of the second point.
 * @param {number} y2 The y-coordinate of the second point.
 * @returns {number} The squared distance between the two points.
 */
function distSq(x1, y1, x2, y2) { let dx = x1 - x2; let dy = y1 - y2; return dx * dx + dy * dy; }

/**
 * Ray-casting point-in-polygon test.
 * @param {number} px
 * @param {number} py
 * @param {Array<{x:number,y:number}>} poly ordered polygon vertices
 * @returns {boolean} true if (px,py) is inside the polygon
 */
function pointInPolygon(px, py, poly) {
    let inside = false;
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        const intersect =
            (yi > py) !== (yj > py) &&
            px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

/**
 * Returns true when the drawn loop actually wraps at least one enabled pole.
 * A pole counts as "wrapped" when its centre falls inside the loop, or the loop
 * passes close enough that the elastic will settle around it. Used to reject
 * stray loops that would otherwise collapse into a meaningless wiggle.
 * @param {Array<{x:number,y:number}>} loop drawn path points
 * @param {Array} polesList current poles
 * @returns {boolean}
 */
function loopWrapsAnyPole(loop, polesList) {
    if (!loop || loop.length < 3) return false;
    const poly = loop.map((p) => ({ x: p.x, y: p.y }));
    for (const pole of polesList) {
        if (!pole.isEnabled || !pole.pos) continue;
        if (pointInPolygon(pole.pos.x, pole.pos.y, poly)) return true;
    }
    return false;
}


let GRID_CELL_SIZE = 10;
/**
 * Calculates and stores grid parameters with fixed padding.
 * @param {number} mult A multiplier for the grid cell size.
 * @returns {object} An object containing the grid parameters.
 */
function calculateGridParameters(mult = 0) {


    gridParams.gridRows = uiElements.offsetSlider.value;
    gridParams.gridCols = uiElements.chaosSlider.value;

    // Set fixed padding values
    gridParams.minPadding = sketchDimensions.width * 0.075;
    gridParams.paddingHorizontal = gridParams.minPadding;
    gridParams.paddingVertical = gridParams.minPadding;

    // Calculate cell size based on available space and fixed padding
    let availableWidth = width - (2 * gridParams.paddingHorizontal);
    let availableHeight = height - (2 * gridParams.paddingVertical);

    gridParams.cellSizeBasedOnWidth = availableWidth / (gridParams.gridCols - 1);
    gridParams.cellSizeBasedOnHeight = availableHeight / (gridParams.gridRows - 1);
    gridParams.cellSize = min(gridParams.cellSizeBasedOnWidth, gridParams.cellSizeBasedOnHeight);

    // Set grid cell size
    if (mult != 0) {
        gridParams.gridCellSize = gridParams.cellSize / 5 / mult;
    } else {
        gridParams.gridCellSize = gridParams.cellSize / 5;
    }


    // Recalculate padding to center the grid
    gridParams.paddingHorizontal = (width - ((gridParams.gridCols - 1) * gridParams.cellSize)) / 2;
    gridParams.paddingVertical = (height - ((gridParams.gridRows - 1) * gridParams.cellSize)) / 2;

    // Calculate pole radius
    gridParams.maxRadius = gridParams.cellSize / 2 * 0.75; // 90% of half the cell size
    gridParams.poleRadius = gridParams.maxRadius;

    return gridParams;
}



/**
 * Sets the line dash pattern for drawing.
 * @param {Array<number>} list An array of numbers specifying the line dash pattern.
 */
function setLineDash(list) {
    drawingContext.setLineDash(list);
}

/* =====================================================================
 * Animation / morphing helpers (added for frame-by-frame animation)
 * ===================================================================== */

/**
 * Cubic ease-in-out. Gives morphs an organic accelerate/settle feel that
 * echoes the spring-physics "style" of the board.
 * @param {number} t value in [0,1]
 * @returns {number} eased value in [0,1]
 */
function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Resamples a closed polyline into exactly `n` points evenly spaced by
 * arc length. This lets two shapes with different point counts be morphed
 * point-for-point, and naturally enlarges/shrinks one outline to fit another.
 * @param {Array<{x:number,y:number}>} pts ordered points of the closed shape
 * @param {number} n number of output points
 * @returns {Array<{x:number,y:number}>}
 */
function resampleClosed(pts, n) {
    const m = pts.length;
    if (m === 0) return [];
    if (m === 1) return Array.from({ length: n }, () => ({ x: pts[0].x, y: pts[0].y }));

    const segLen = [];
    let total = 0;
    for (let i = 0; i < m; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % m];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        segLen.push(d);
        total += d;
    }
    if (total === 0) return Array.from({ length: n }, () => ({ x: pts[0].x, y: pts[0].y }));

    const result = [];
    const step = total / n;
    let idx = 0;
    let acc = 0;
    for (let k = 0; k < n; k++) {
        const target = k * step;
        while (idx < m - 1 && acc + segLen[idx] < target) {
            acc += segLen[idx];
            idx++;
        }
        const a = pts[idx % m];
        const b = pts[(idx + 1) % m];
        const segd = segLen[idx % m] || 1;
        const f = Math.min(1, Math.max(0, (target - acc) / segd));
        result.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    }
    return result;
}

/**
 * Finds the rotational offset of `b` that best aligns it to `a` (both same
 * length). Prevents shapes from "twisting" inside-out as they morph.
 * @returns {number} index offset to rotate b by
 */
function bestRotationOffset(a, b) {
    const n = a.length;
    if (n === 0) return 0;
    const stride = Math.max(1, Math.floor(n / 40));
    const sampleStride = Math.max(1, Math.floor(n / 20));
    let best = 0;
    let bestD = Infinity;
    for (let off = 0; off < n; off += stride) {
        let sum = 0;
        for (let i = 0; i < n; i += sampleStride) {
            const bi = (i + off) % n;
            const dx = a[i].x - b[bi].x;
            const dy = a[i].y - b[bi].y;
            sum += dx * dx + dy * dy;
        }
        if (sum < bestD) {
            bestD = sum;
            best = off;
        }
    }
    return best;
}

/**
 * Rotates an array left by `off` positions (non-destructive).
 */
function rotateArray(arr, off) {
    const n = arr.length;
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = arr[(i + off) % n];
    return out;
}

/**
 * Signed area of a closed polygon (shoelace). Sign encodes winding direction:
 * positive for one orientation, negative for the other. Used to keep two shapes
 * wound the same way before morphing so they don't turn inside-out.
 */
function signedArea(pts) {
    let a = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
        const p = pts[i];
        const q = pts[(i + 1) % n];
        a += p.x * q.y - q.x * p.y;
    }
    return a / 2;
}

/**
 * Centroid of a list of points.
 */
function pointsCentroid(pts) {
    let x = 0;
    let y = 0;
    for (const p of pts) {
        x += p.x;
        y += p.y;
    }
    const n = pts.length || 1;
    return { x: x / n, y: y / n };
}

/**
 * Interpolates two HSB colors, taking the shortest path around the hue wheel.
 * Lets each shape keep its own colour through a morph (top square -> top circle
 * in its own colour, etc.).
 * @param {Array<number>} c1 [h,s,b]
 * @param {Array<number>} c2 [h,s,b]
 * @param {number} t blend amount [0,1]
 * @returns {Array<number>} blended [h,s,b]
 */
function lerpHSB(c1, c2, t) {
    const h1 = c1[0];
    const h2 = c2[0];
    const dh = ((h2 - h1 + 540) % 360) - 180;
    const h = (h1 + dh * t + 360) % 360;
    return [h, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t];
}

/**
 * Converts HSB (h:0-360, s:0-100, b:0-100) to an RGB array [0-255].
 */
function hsbToRgb(h, s, b) {
    s /= 100;
    b /= 100;
    const k = (n) => (n + h / 60) % 6;
    const f = (n) => b * (1 - s * Math.max(0, Math.min(k(n), 4 - k(n), 1)));
    return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}

/**
 * Converts an HSB array to a #rrggbb hex string (for <input type=color>).
 */
function hsbToHex(hsb) {
    const [r, g, b] = hsbToRgb(hsb[0], hsb[1], hsb[2]);
    const h = (v) => v.toString(16).padStart(2, "0");
    return "#" + h(r) + h(g) + h(b);
}

/**
 * Converts a #rrggbb hex string to an HSB array [h,s,b].
 */
function hexToHsb(hex) {
    hex = hex.replace("#", "");
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return rgbToHsb(r, g, b);
}

