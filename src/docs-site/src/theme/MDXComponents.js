import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import useIsBrowser from '@docusaurus/useIsBrowser';
import MDXComponents from '@theme-original/MDXComponents';

const h = React.createElement;

// Under this many pixels on both sides an image is an icon or a badge, with nothing to enlarge.
const SMALL_IMAGE_PX = 200;

// The picture in a modal dialog, fitted to the screen, or zoomed to a point given as fractions of its width and height.
function ImageViewer({ src, alt, onClose }) {
  const dialogRef = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const stageRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const imageRef = useRef(/** @type {HTMLImageElement | null} */ (null));
  const [zoom, setZoom] = useState(/** @type {{ width: number, x: number, y: number } | null} */ (null));
  const [loaded, setLoaded] = useState(false);

  // showModal focuses the dialog's first control, the zoom button.
  useEffect(() => /** @type {HTMLDialogElement} */ (dialogRef.current).showModal(), []);

  useLayoutEffect(() => {
    if (!zoom) return;
    const stage = /** @type {HTMLDivElement} */ (stageRef.current);
    const area = stage.getBoundingClientRect();
    const picture = /** @type {HTMLImageElement} */ (imageRef.current).getBoundingClientRect();
    stage.scrollLeft += picture.left + zoom.x * picture.width - area.left - stage.clientWidth / 2;
    stage.scrollTop += picture.top + zoom.y * picture.height - area.top - stage.clientHeight / 2;
  }, [zoom]);

  // At least twice the fitted width, so a small image or one with no size of its own still visibly zooms.
  const zoomTo = (x, y) => {
    // The zoomed width comes from the loaded picture.
    if (!loaded) return;
    const image = /** @type {HTMLImageElement} */ (imageRef.current);
    setZoom({ width: Math.max(image.naturalWidth, 2 * image.offsetWidth), x, y });
  };
  const close = () => dialogRef.current?.close();

  return h('dialog', {
    ref: dialogRef,
    className: 'image-viewer',
    'aria-label': 'Expanded image',
    onClose,
    // A click beside the picture closes: its target is the dialog or the stage, never the picture or the controls.
    onClick: (event) => { if (event.target === dialogRef.current || event.target === stageRef.current) close(); },
  },
    h('div', { className: 'image-viewer-controls' },
      h('button', { type: 'button', 'aria-disabled': !loaded, onClick: () => (zoom ? setZoom(null) : zoomTo(0.5, 0.5)) }, zoom ? 'Zoom out' : 'Zoom in'),
      h('button', { type: 'button', onClick: close }, 'Close')),
    h('div', {
      ref: stageRef,
      className: 'image-viewer-stage',
      role: 'region',
      'aria-label': 'Image area',
      // Focusable only while there is something to pan; -1 keeps focus on it through zooming out.
      tabIndex: zoom ? 0 : -1,
    }, h('img', {
      ref: imageRef,
      src,
      alt,
      onLoad: () => setLoaded(true),
      className: zoom ? 'zoomed' : undefined,
      style: zoom ? { width: zoom.width } : undefined,
      onClick: (event) => {
        if (zoom) return setZoom(null);
        const picture = event.currentTarget.getBoundingClientRect();
        zoomTo((event.clientX - picture.left) / picture.width, (event.clientY - picture.top) / picture.height);
      },
    })));
}

// Disabled and without a viewer until the page runs in a browser, so the built page promises nothing.
function ExpandableImage({ image }) {
  const isBrowser = useIsBrowser();
  const triggerRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [open, setOpen] = useState(false);
  const { src, alt } = image.props;

  return h('div', { className: 'expandable-image' },
    h('button', {
      ref: triggerRef,
      type: 'button',
      'aria-haspopup': 'dialog',
      'aria-label': alt ? `Expand image: ${alt}` : 'Expand image',
      disabled: !isBrowser,
      onClick: () => setOpen(true),
    }, image, h('span', { className: 'expandable-image-hint', 'data-pagefind-ignore': true }, 'Expand')),
    open && h(ImageViewer, {
      src,
      alt,
      onClose: () => {
        setOpen(false);
        // Safari does not focus a clicked button, so the dialog cannot be relied on to return focus.
        triggerRef.current?.focus();
      },
    }));
}

// An image alone in its paragraph expands. The wrapper replaces the paragraph, so it keeps the full column and may
// hold a dialog.
function Paragraph(props) {
  const children = React.Children.toArray(props.children);
  const [only] = children;
  if (children.length === 1 && React.isValidElement(only) && only.type === MDXComponents.img) {
    const image = /** @type {React.ReactElement<React.ComponentProps<'img'>>} */ (only);
    // An image of unknown size gives NaN here, so it stays expandable.
    if (!(Math.max(Number(image.props.width), Number(image.props.height)) < SMALL_IMAGE_PX)) {
      return h(ExpandableImage, { image });
    }
  }
  return h('p', props);
}

// Every table takes keyboard focus, because any table can grow wider than its column at a narrow width and scroll.
export default {
  ...MDXComponents,
  p: Paragraph,
  table: (props) => h('table', { tabIndex: 0, ...props }),
};
