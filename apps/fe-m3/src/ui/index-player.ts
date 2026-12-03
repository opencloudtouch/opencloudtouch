/**
 * Group B of the component catalog: player and devices.
 * Import from here (`import { SegmentedControl, DeviceCard } from "<path to>/ui/index-player"`).
 * Every visible and aria text is a prop; the components hard-code no language.
 */
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from "./SegmentedControl";
export { IconToggle, type IconToggleProps } from "./IconToggle";
export {
  TransportBar,
  TransportKey,
  type TransportBarProps,
  type TransportKeyProps,
} from "./Transport";
export { VolumeControl, type VolumeControlProps } from "./VolumeControl";
export { AVATAR_TONES, Avatar, avatarInitials, avatarTone, type AvatarProps } from "./Avatar";
export { NowPlaying, type NowPlayingProps, type NowPlayingState } from "./NowPlaying";
export { TruncatedText, type TruncatedTextProps } from "./TruncatedText";
export {
  PresetList,
  PresetTile,
  type PresetListProps,
  type PresetState,
  type PresetTileProps,
} from "./Preset";
export {
  DeviceCard,
  DeviceWhen,
  type DeviceCardProps,
  type DeviceSetupLink,
  type DeviceState,
  type DeviceWhenProps,
} from "./DeviceCard";
export { Carousel, type CarouselItem, type CarouselProps } from "./Carousel";
export { InlineEdit, type InlineEditProps } from "./InlineEdit";
export {
  ActionCard,
  SelectableCard,
  SelectableCardGroup,
  type ActionCardProps,
  type SelectableCardGroupProps,
  type SelectableCardProps,
} from "./SelectableCard";
