import React, { type ComponentProps } from 'react';
import { ContactShadows } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';

/**
 * drei's ContactShadows relies on `gl.autoClear`, which postprocessing's EffectComposer switches off.
 * Without this, every model ever shown leaves its shadow behind. Negative priority runs it first.
 */
export const GroundContactShadows: React.FC<ComponentProps<typeof ContactShadows>> = (props) => {
  useFrame(({ gl }) => {
    gl.autoClear = true;
  }, -1);
  return <ContactShadows {...props} />;
};
