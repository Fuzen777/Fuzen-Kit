import { useEffect, useRef, type RefObject } from "react";
import { acquireModalLayer, type ModalLayer } from "../core/modal.js";

/** This dialog's place among the open ones, while `open`. Only the top one answers Escape and keeps Tab. */
export function useModalLayer(open: boolean): RefObject<ModalLayer | null> {
  const layerRef = useRef<ModalLayer | null>(null);
  useEffect(() => {
    if (!open) return;
    const layer = acquireModalLayer();
    layerRef.current = layer;
    return () => {
      layer.release();
      layerRef.current = null;
    };
  }, [open]);
  return layerRef;
}
