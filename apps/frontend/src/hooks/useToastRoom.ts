import { useLayoutEffect, useRef } from "react";

/** Space above and below the toast. */
const GAP = 8;

const setPx = (name: string, px: number) => {
  const { style } = document.documentElement;
  if (px > 0) style.setProperty(name, `${px}px`);
  else style.removeProperty(name);
};

/**
 * Keeps a toast from covering controls for good.
 *
 * Every toast starts below the connection notice (--toast-notice). A toast that stays also gets as
 * much room as it is high at the start of the page (--toast-room, app-shell.css), so everything
 * under it can be scrolled clear. The page is scrolled by the same amount: nothing on the screen
 * moves when the toast comes. The room outlives a toast that is replaced by the next one.
 */
export function useToastRoom(toastId: number | undefined, stays: boolean): void {
  const shown = toastId !== undefined;
  const roomRef = useRef(0);

  useLayoutEffect(() => {
    const main = document.getElementById("main-content");
    const toast = document.querySelector<HTMLElement>(".toast");
    if (!shown || !main || !toast) return;
    const header = document.querySelector(".app-header");

    const update = () => {
      if (!toast.isConnected) return; // it fades: the room goes with the toast
      setPx(
        "--toast-notice",
        main.getBoundingClientRect().top - (header?.getBoundingClientRect().bottom ?? 0)
      );
      const room = stays ? toast.offsetHeight + 2 * GAP : 0;
      if (room !== roomRef.current) moveContent(main, room - roomRef.current, room);
      roomRef.current = room;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(toast);
    observer.observe(main);
    return () => observer.disconnect();
  }, [toastId, shown, stays]);

  const needsRoom = shown && stays;
  useLayoutEffect(() => {
    if (!needsRoom) return;
    return () => {
      const main = document.getElementById("main-content");
      if (main) moveContent(main, -roomRef.current, 0);
      roomRef.current = 0;
    };
  }, [needsRoom]);

  useLayoutEffect(() => {
    if (!shown) return;
    return () => setPx("--toast-notice", 0);
  }, [shown]);
}

/** Changes the room at the start of the page and scrolls along, so that the content stays in place. */
function moveContent(main: HTMLElement, by: number, room: number) {
  const top = main.scrollTop + by;
  setPx("--toast-room", room);
  setPx("--toast-room-end", 0);
  // A short page cannot scroll that far without room at its end
  if (room > 0) setPx("--toast-room-end", top - (main.scrollHeight - main.clientHeight));
  main.scrollTop = top;
}
