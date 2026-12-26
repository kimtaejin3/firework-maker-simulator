export type FireworkType = 'rocket' | 'fountain' | 'grand' | 'shell' | 'candle' | 'sparkler';

export type FireworkPattern =
  | 'circle'
  | 'heart'
  | 'star'
  | 'spiral'
  | 'willow'
  | 'flower'
  | 'ring'
  | 'smile'
  | 'custom';

export type AppStage =
  | 'main'
  | 'workshop'
  | 'packaging'
  | 'inspection'
  | 'launch'
  | 'result'
  | 'collection';

export type WorkshopStep = 'body' | 'materials' | 'design';

export type CameraMode = 'firstPerson' | 'free' | 'track' | 'cinematic';

export type QualityTier = 'low' | 'medium' | 'high';

export type SurfaceFinish = 'kraft' | 'glossy' | 'metallic' | 'matte';

export type SizePreset = 'compact' | 'standard' | 'grand';

export type LaunchState = 'placing' | 'ready' | 'countdown' | 'launching' | 'finished';

export type VirtualMaterialId =
  | 'red-stardust'
  | 'blue-crystal'
  | 'golden-sparkle'
  | 'rainbow-gem'
  | 'twinkle-powder'
  | 'moonlight-pearl';

export interface VirtualMaterialEffectBoost {
  brightness?: number;
  sparkleIntensity?: number;
  colorTransition?: number;
  trailLength?: number;
  particleDensity?: number;
}

export interface VirtualMaterial {
  id: VirtualMaterialId;
  name: string;
  subtitle: string;
  color: string;
  accentColor: string;
  effectBoost: VirtualMaterialEffectBoost;
}

export type PackagingTemplateId =
  | 'kraft-natural'
  | 'korean-retro'
  | 'red-traditional'
  | 'gold-premium'
  | 'black-luxury'
  | 'cute-character'
  | 'pastel-dream'
  | 'neon-cyber'
  | 'cosmic-space'
  | 'christmas'
  | 'new-year'
  | 'korean-dancheong'
  | 'minimal-studio';

export type PackagingPatternId =
  | 'none'
  | 'stripes'
  | 'dots'
  | 'stars'
  | 'waves'
  | 'grid'
  | 'dancheong'
  | 'sunburst';

export interface StickerItem {
  id: string;
  emoji: string;
  label: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export interface PackagingDesign {
  templateId: PackagingTemplateId;
  backgroundColor: string;
  secondaryColor: string;
  patternId: PackagingPatternId;
  productName: string;
  brandName: string;
  fontFamily: string;
  stickers: StickerItem[];
  customImage: string | null;
}

export interface VisualEffectSettings {
  brightness: number; // 0.4 - 1.6
  particleDensity: number; // 0.4 - 1.6
  visualSpread: number; // 0.5 - 1.6
  trailLength: number; // 0.3 - 1.6
  sparkleIntensity: number; // 0.0 - 1.5
  animationDuration: number; // 0.6 - 1.6
  colorTransition: number; // 0.0 - 1.0
  randomSeed: number;
}

export interface FireworkScore {
  beauty: number;
  colorHarmony: number;
  patternClarity: number;
  showmanship: number;
  packagingDesign: number;
  originality: number;
  total: number;
  grade: 'S' | 'A' | 'B' | 'C';
  comment: string;
}

export interface CustomPatternPoint {
  x: number;
  y: number;
}

export interface FireworkProduct {
  id: string;
  collectionNumber: string;
  name: string;
  brandName: string;
  description: string;
  seriesName: string;
  creatorName: string;
  fireworkType: FireworkType;
  sizePreset: SizePreset;
  surfaceFinish: SurfaceFinish;
  baseColor: string;
  virtualMaterialIds: VirtualMaterialId[];
  colors: string[];
  pattern: FireworkPattern;
  customPatternPoints: CustomPatternPoint[];
  visualEffectSettings: VisualEffectSettings;
  packagingDesign: PackagingDesign;
  thumbnail: string | null;
  launchSnapshot: string | null;
  score: FireworkScore | null;
  createdAt: string;
  updatedAt: string;
}

export interface FireworkColorOption {
  id: string;
  name: string;
  hex: string;
  glowHex: string;
  swatch: string;
  isRainbow?: boolean;
}

export interface FireworkPatternOption {
  id: FireworkPattern;
  name: string;
  subtitle: string;
  symbol: string;
}

export interface PackagingTemplateOption {
  id: PackagingTemplateId;
  name: string;
  subtitle: string;
  backgroundColor: string;
  secondaryColor: string;
  accentColor: string;
  /** Default ink colour for user-entered text on this paper */
  textColor: string;
  /** Hot-foil colour stamped into the metalness / roughness maps */
  foilColor: string;
  /** Matte paper roughness before foil and grain (0..1) */
  paperRoughness: number;
  /** Paper metalness; 0 for real paper, high only for full-foil stock */
  paperMetalness: number;
  /** Stamp the product name in foil instead of ink */
  foilTitle: boolean;
  patternId: PackagingPatternId;
  fontFamily: string;
}

export interface StickerLibraryOption {
  id: string;
  emoji: string;
  label: string;
  accentColor: string;
}

export interface AnalyticsEvent {
  name: string;
  timestamp: string;
  payload?: Record<string, unknown>;
}
