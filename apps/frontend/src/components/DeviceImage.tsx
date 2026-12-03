import { Avatar, type AvatarProps } from "../ui";
import { getDeviceImage, getDeviceDisplayName } from "../utils/deviceImages";

/**
 * DeviceImage Component
 * Renders the product image of a device type as a library `Avatar` (an unknown model or a broken image falls back to
 * the initials of the model name).
 */

type SizeOption = "small" | "medium" | "large" | "full";

interface DeviceImageProps {
  deviceType?: string | null;
  alt?: string;
  className?: string;
  showLabel?: boolean;
  size?: SizeOption;
}

const AVATAR_SIZE: Record<SizeOption, AvatarProps["size"]> = {
  small: 44,
  medium: 64,
  large: "cover",
  full: "cover",
};

export default function DeviceImage({
  deviceType,
  alt,
  className = "",
  showLabel = false,
  size = "medium",
}: DeviceImageProps) {
  const imagePath = getDeviceImage(deviceType);
  const displayName = getDeviceDisplayName(deviceType);

  return (
    <div className={`device-image-container ${className}`.trim()}>
      <Avatar
        size={AVATAR_SIZE[size]}
        src={imagePath}
        name={displayName}
        label={alt || displayName}
      />
      {showLabel && <p className="ui-small">{displayName}</p>}
    </div>
  );
}
