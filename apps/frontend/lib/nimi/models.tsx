import { createContext, useContext } from 'react';
import { AppModelConfigSurface } from '@nimiplatform/kit/features/model-config/ui';
import type { NimiAppScope } from '@nimiplatform/kit/core/app-session';

export const ResumeScope = createContext<NimiAppScope | null>(null);
export function ResumeModels() {
  const scope = useContext(ResumeScope);
  return (
    scope && (
      <AppModelConfigSurface
        scope={scope}
        appId="io.github.nimiplatform.resume-matcher"
        capabilityContracts={['text.generate']}
        language={navigator.language}
      />
    )
  );
}
