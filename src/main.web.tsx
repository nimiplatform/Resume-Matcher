import { mountResumeMatcher } from "./workspace";

const dispose = mountResumeMatcher({ carrier: "web" });
if (import.meta.hot) import.meta.hot.dispose(dispose);
