import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { formatHour, useAquarium } from '../state/store';

/**
 * Listens for snapshot requests from the HUD, renders one crisp frame on demand, and downloads
 * a PNG without keeping `preserveDrawingBuffer` enabled on the WebGL context.
 */
export const SnapshotHandler = () => {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const snapshotRequest = useAquarium((state) => state.snapshotRequest);

  useEffect(() => {
    if (snapshotRequest === 0) return;
    gl.render(scene, camera);
    const dataUrl = gl.domElement.toDataURL('image/png');
    const stamp = formatHour(useAquarium.getState().displayHour).replace(':', '');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `vibe-aquarium-${stamp}.png`;
    link.click();
  }, [snapshotRequest, gl, scene, camera]);

  return null;
};
