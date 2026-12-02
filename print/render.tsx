import { createRoot } from "react-dom/client";
import PrintResume from "@/app/print/resumes/[id]/page";
import PrintLetter from "@/app/print/cover-letter/[id]/page";
import "@/app/(default)/css/globals.css";

const [, , kind, id] = location.pathname.split("/");
const render = kind === "cover-letter" ? PrintLetter : PrintResume;
const content = await render({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(location.search))),
});
createRoot(document.getElementById("root")!).render(content);
