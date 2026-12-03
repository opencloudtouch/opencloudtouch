import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Device } from "../api/devices";
import { Carousel } from "../ui";
import { applyHooks } from "../utils/testHooks";

export type { Device } from "../api/devices";

interface DeviceSwiperProps {
  devices: Device[];
  currentIndex: number;
  onIndexChange: (index: number) => void;
  /** The card of the device at `currentIndex`. Only that slide holds content; the others stay empty. */
  children: ReactNode;
}

/**
 * Pages through the devices (library `Carousel`): previous and next buttons, a row of dots, a sticky bar with the
 * device name and "Device n of N", arrow keys on the bar, swipe as a shortcut.
 * Every Device card is built from hooks of the CURRENT device, so only the active slide renders it.
 */
export default function DeviceSwiper({
  devices,
  currentIndex,
  onIndexChange,
  children,
}: Readonly<DeviceSwiperProps>) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);

  // Test hooks of the established Cypress specs (the library renders dots, arrows and slides itself)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll(".ds-card-shell").forEach((el) => {
      el.classList.remove("ds-card-shell");
      el.removeAttribute("data-state");
    });
    applyHooks(root, [
      { selector: ".ui-carousel-dot", classes: ["ds-dot"] },
      {
        selector: ".ui-carousel-nav--prev",
        classes: ["ds-arrow", "ds-arrow--prev"],
        attrs: { "data-test": "device-prev" },
      },
      {
        selector: ".ui-carousel-nav--next",
        classes: ["ds-arrow", "ds-arrow--next"],
        attrs: { "data-test": "device-next" },
      },
      {
        selector: ".ui-carousel-slide",
        nth: currentIndex,
        classes: ["ds-card-shell"],
        attrs: { "data-state": "current" },
      },
    ]);
  });

  const items = devices.map((device, index) => ({
    id: device.device_id,
    name: (device.stereo_pair_name || device.name) ?? "",
    content: index === currentIndex ? children : null,
  }));

  return (
    <div ref={rootRef} data-test="device-swiper">
      <Carousel
        sticky
        items={items}
        index={currentIndex}
        onIndexChange={onIndexChange}
        label={t("nav.devices")}
        roleDescription={t("a11y.carousel", "carousel")}
        prevLabel={t("player.prevDevice")}
        nextLabel={t("player.nextDevice")}
        dotsLabel={t("a11y.deviceSelection")}
        dotLabel={(_, name) => t("a11y.switchToDevice", { name })}
        statusText={(index, count) => t("a11y.deviceCounter", { current: index + 1, total: count })}
      />
    </div>
  );
}
