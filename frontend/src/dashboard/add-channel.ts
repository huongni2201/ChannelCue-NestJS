import { createStore } from "@/shared/lib/store";

/** The add-channel dialog is mounted once in the shell (<AddChannelHost/>) and watches this. */
export const addChannelOpen = createStore(false);
export const openAddChannel = () => addChannelOpen.set(true);
