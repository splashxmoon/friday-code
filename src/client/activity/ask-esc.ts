import { createContext } from "react";

/** True where Esc is the surrounding window's (the quick start panel collapses on it): there Esc never answers an ask (useAskKeys), ⌘↵ still does. Its own small file so the panel can set it without loading the chat. */
export const AskEscOff = createContext(false);
