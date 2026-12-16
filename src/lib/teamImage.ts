import { domToBlob } from 'modern-screenshot';

/** Board chrome that only makes sense while editing, left out of team images. */
const HIDDEN_IN_CAPTURE = [
  '.pick-remove',
  '.lane-add',
  '.team-hint',
  '.slot-actions .btn',
  '.slot-note-empty',
  '[data-capture-hide]',
];

/** Lanes are laid out side by side in the image, whatever the window width. */
const LANE_WIDTH = 270;
const LANE_GAP = 14;
const PADDING = 16;

/** A 1x1 transparent PNG, drawn in place of portraits the browser can't read back. */
const BLANK_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * Renders one team's section of the board to a PNG. The section is copied into an
 * off-screen box sized so every lane sits in one row, then that copy is captured.
 */
export async function renderTeamImage(element: HTMLElement): Promise<Blob> {
  const laneCount = element.querySelectorAll('.board > .lane').length || 1;
  const contentWidth = laneCount * LANE_WIDTH + (laneCount - 1) * LANE_GAP;

  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden', 'true');
  Object.assign(stage.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    pointerEvents: 'none',
  });
  const copy = element.cloneNode(true) as HTMLElement;
  Object.assign(copy.style, {
    width: `${contentWidth}px`,
    margin: '0',
    padding: `${PADDING}px`,
    boxSizing: 'content-box',
    background: getComputedStyle(document.body).backgroundColor,
  });
  const board = copy.querySelector<HTMLElement>('.board');
  if (board) board.style.gridTemplateColumns = `repeat(${laneCount}, ${LANE_WIDTH}px)`;
  // React keeps input values as properties; carry them over so names show up.
  const sourceInputs = element.querySelectorAll('input');
  copy.querySelectorAll('input').forEach((input, index) => {
    input.value = sourceInputs[index]?.value ?? '';
    input.setAttribute('value', input.value);
    input.removeAttribute('placeholder');
  });
  // Removed before capture (not just skipped) so the layout closes up around them.
  copy.querySelectorAll(HIDDEN_IN_CAPTURE.join(',')).forEach((node) => node.remove());
  // A card's action row only earns its space in the image when it holds a note.
  copy.querySelectorAll<HTMLElement>('.slot-actions').forEach((row) => {
    if (!row.querySelector('.slot-note:not(.slot-note-empty)')) row.remove();
  });
  stage.appendChild(copy);
  document.body.appendChild(stage);

  try {
    const blob = await domToBlob(copy, {
      type: 'image/png',
      scale: Math.max(2, window.devicePixelRatio || 1),
      fetch: { placeholderImage: BLANK_IMAGE },
    });
    if (!blob) throw new Error('The browser could not render the image.');
    return blob;
  } finally {
    stage.remove();
  }
}

export type CopyResult = 'copied' | 'downloaded';

/**
 * Copies the team image to the clipboard. The blob is handed over as a promise so Safari
 * still counts the click as the user gesture. Browsers without image clipboard support
 * get a PNG download instead.
 */
export async function copyTeamImage(element: HTMLElement, fileName: string): Promise<CopyResult> {
  const blobPromise = renderTeamImage(element);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
      return 'copied';
    } catch (error) {
      // Rendering failures shouldn't turn into a download; only clipboard refusals should.
      await blobPromise;
      console.warn('Clipboard write failed, downloading instead', error);
    }
  }
  const blob = await blobPromise;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName.replace(/[^\w\- ]+/g, '').trim() || 'team'}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
