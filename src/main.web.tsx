import { createWebNimiAppSession, type NimiRemoteAppConfig } from "@nimiplatform/kit/auth/app/web";
import { mountResumeMatcher } from "./workspace";
declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig;
const dispose = mountResumeMatcher(createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__), null);
if (import.meta.hot) import.meta.hot.dispose(dispose);
