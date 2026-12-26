import type {
  FireworkColorOption,
  FireworkPattern,
  FireworkPatternOption,
  FireworkProduct,
  FireworkScore,
  FireworkType,
  PackagingTemplateOption,
  SizePreset,
  StickerLibraryOption,
  SurfaceFinish,
  VirtualMaterial,
} from '../types/firework';

export const RAINBOW_COLOR_TOKEN = 'rainbow';

export const VIRTUAL_MATERIALS: VirtualMaterial[] = [
  {
    id: 'red-stardust',
    name: '레드 스타 더스트',
    subtitle: '선명한 루비빛 광채와 강렬한 발광 에너지',
    color: '#ff4264',
    accentColor: '#ff96a8',
    effectBoost: {
      brightness: 0.14,
      trailLength: 0.08,
    },
  },
  {
    id: 'blue-crystal',
    name: '블루 크리스탈',
    subtitle: '깊은 밤바다를 닮은 사파이어빛 청량한 여운',
    color: '#3aa8ff',
    accentColor: '#9be0ff',
    effectBoost: {
      brightness: 0.1,
      particleDensity: 0.12,
    },
  },
  {
    id: 'golden-sparkle',
    name: '골든 스파클',
    subtitle: '우아하게 길게 드리워지는 황금빛 유성 꼬리',
    color: '#ffd166',
    accentColor: '#fff1b8',
    effectBoost: {
      trailLength: 0.22,
      brightness: 0.08,
    },
  },
  {
    id: 'rainbow-gem',
    name: '레인보우 젬',
    subtitle: '시간에 따라 은은하게 변주되는 오로라 스펙트럼',
    color: '#d96bff',
    accentColor: '#67f2ff',
    effectBoost: {
      colorTransition: 0.35,
      sparkleIntensity: 0.1,
    },
  },
  {
    id: 'twinkle-powder',
    name: '트윙클 파우더',
    subtitle: '별빛처럼 자잘하게 반짝이는 섬세한 점멸 연출',
    color: '#fff08a',
    accentColor: '#ffffff',
    effectBoost: {
      sparkleIntensity: 0.28,
      particleDensity: 0.08,
    },
  },
  {
    id: 'moonlight-pearl',
    name: '문라이트 펄',
    subtitle: '은하수처럼 풍성하게 퍼지는 진줏빛 입자 밀도',
    color: '#dce9ff',
    accentColor: '#a6c8ff',
    effectBoost: {
      particleDensity: 0.22,
      trailLength: 0.1,
    },
  },
];

export const FIREWORK_COLORS: FireworkColorOption[] = [
  {
    id: 'red',
    name: '빨강',
    hex: '#ff385c',
    glowHex: '#ff7a92',
    swatch: '#ff385c',
  },
  {
    id: 'orange',
    name: '주황',
    hex: '#ff8528',
    glowHex: '#ffba73',
    swatch: '#ff8528',
  },
  {
    id: 'yellow',
    name: '노랑',
    hex: '#ffe14d',
    glowHex: '#fff3a6',
    swatch: '#ffe14d',
  },
  {
    id: 'green',
    name: '초록',
    hex: '#32e88c',
    glowHex: '#8affc4',
    swatch: '#32e88c',
  },
  {
    id: 'blue',
    name: '파랑',
    hex: '#3b9eff',
    glowHex: '#94ccff',
    swatch: '#3b9eff',
  },
  {
    id: 'purple',
    name: '보라',
    hex: '#b366ff',
    glowHex: '#d9b0ff',
    swatch: '#b366ff',
  },
  {
    id: 'pink',
    name: '분홍',
    hex: '#ff6ec7',
    glowHex: '#ffb5e3',
    swatch: '#ff6ec7',
  },
  {
    id: 'white',
    name: '흰색',
    hex: '#f8fbff',
    glowHex: '#ffffff',
    swatch: '#f8fbff',
  },
  {
    id: 'gold',
    name: '금색',
    hex: '#ffd15c',
    glowHex: '#fff0b3',
    swatch: 'linear-gradient(135deg, #fff2b2 0%, #f5b935 55%, #b87b16 100%)',
  },
  {
    id: 'silver',
    name: '은색',
    hex: '#d6e4f5',
    glowHex: '#f5f9ff',
    swatch: 'linear-gradient(135deg, #ffffff 0%, #c8d7eb 55%, #8da0b8 100%)',
  },
  {
    id: 'rainbow',
    name: '무지개',
    hex: RAINBOW_COLOR_TOKEN,
    glowHex: '#ff8ae2',
    swatch:
      'conic-gradient(from 0deg, #ff385c, #ff8528, #ffe14d, #32e88c, #3b9eff, #b366ff, #ff385c)',
    isRainbow: true,
  },
];

export const FIREWORK_PATTERNS: FireworkPatternOption[] = [
  {
    id: 'circle',
    name: '원형',
    subtitle: '균형 잡힌 정통 구형 국화 불꽃',
    symbol: '◉',
  },
  {
    id: 'heart',
    name: '하트',
    subtitle: '밤하늘에 선명히 떠오르는 로맨틱 하트',
    symbol: '♥',
  },
  {
    id: 'star',
    name: '별',
    subtitle: '다섯 꼭짓점이 또렷한 빛나는 별자리',
    symbol: '★',
  },
  {
    id: 'spiral',
    name: '나선형',
    subtitle: '은하수처럼 회전하며 퍼지는 나선 궤적',
    symbol: '🌀',
  },
  {
    id: 'willow',
    name: '버드나무형',
    subtitle: '길게 늘어지며 내려앉는 황금빛 커튼',
    symbol: '🌾',
  },
  {
    id: 'flower',
    name: '꽃 모양',
    subtitle: '여섯 잎 꽃봉오리가 활짝 피어나는 형태',
    symbol: '✿',
  },
  {
    id: 'ring',
    name: '링 형태',
    subtitle: '토성 고리처럼 우아한 원형 빛의 테두리',
    symbol: '◎',
  },
  {
    id: 'smile',
    name: '스마일',
    subtitle: '모두를 웃게 하는 유쾌한 미소 패턴',
    symbol: '☺',
  },
  {
    id: 'custom',
    name: '직접 그리기',
    subtitle: '캔버스에 그린 나만의 실루엣을 밤하늘에',
    symbol: '✎',
  },
];

export const PACKAGING_TEMPLATES: PackagingTemplateOption[] = [
  {
    id: 'korean-retro',
    name: '한국 레트로',
    subtitle: '따뜻한 미색 종이와 주홍빛 인쇄 감성',
    backgroundColor: '#f3e5c8',
    secondaryColor: '#c83e2b',
    accentColor: '#1f2b3d',
    patternId: 'sunburst',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: '特選 花火',
  },
  {
    id: 'red-traditional',
    name: '빨간 전통',
    subtitle: '깊은 다홍빛 바탕과 금박 구름 테두리',
    backgroundColor: '#9e1922',
    secondaryColor: '#f2c864',
    accentColor: '#fff2cc',
    patternId: 'waves',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: '慶祝 煙火',
  },
  {
    id: 'gold-premium',
    name: '금색 프리미엄',
    subtitle: '샴페인 골드 광택과 아르데코 방사선',
    backgroundColor: '#d4a84b',
    secondaryColor: '#1a1510',
    accentColor: '#fff3c4',
    patternId: 'sunburst',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: 'GRAND EDITION',
  },
  {
    id: 'black-luxury',
    name: '검정 고급',
    subtitle: '흑요석 매트 질감 위 섬세한 골드 포일',
    backgroundColor: '#121318',
    secondaryColor: '#e2bd6b',
    accentColor: '#f6e2a8',
    patternId: 'grid',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: 'NOIR ATELIER',
  },
  {
    id: 'cute-character',
    name: '귀여운 캐릭터',
    subtitle: '복숭아빛 도트와 웃는 별·달 일러스트',
    backgroundColor: '#ffe2d6',
    secondaryColor: '#ff7096',
    accentColor: '#4c9aff',
    patternId: 'dots',
    fontFamily: '"Pretendard Variable", sans-serif',
    suggestedLogo: 'POP STAR',
  },
  {
    id: 'pastel-dream',
    name: '파스텔',
    subtitle: '라벤더·민트·피치가 어우러진 몽환 수채화',
    backgroundColor: '#e5dcf9',
    secondaryColor: '#98e2d5',
    accentColor: '#ff9ec4',
    patternId: 'stars',
    fontFamily: '"Pretendard Variable", sans-serif',
    suggestedLogo: 'DREAM SKY',
  },
  {
    id: 'neon-cyber',
    name: '네온',
    subtitle: '사이버 인디고 그리드와 마젠타·시안 광선',
    backgroundColor: '#0e0b24',
    secondaryColor: '#ff2bd6',
    accentColor: '#24f0ff',
    patternId: 'grid',
    fontFamily: '"Pretendard Variable", sans-serif',
    suggestedLogo: 'CYBER NOVA',
  },
  {
    id: 'cosmic-space',
    name: '우주',
    subtitle: '성운 그라데이션과 별자리·토성 모티프',
    backgroundColor: '#0b122b',
    secondaryColor: '#7b5cff',
    accentColor: '#ffe07d',
    patternId: 'stars',
    fontFamily: '"Pretendard Variable", sans-serif',
    suggestedLogo: 'COSMOS LAB',
  },
  {
    id: 'christmas',
    name: '크리스마스',
    subtitle: '딥 그린·크림슨 리본과 겨울 눈꽃 패턴',
    backgroundColor: '#134734',
    secondaryColor: '#c92a35',
    accentColor: '#f5d27a',
    patternId: 'stripes',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: 'WINTER NOEL',
  },
  {
    id: 'new-year',
    name: '새해 기념',
    subtitle: '짙은 남색 밤하늘 위 황금 해돋이와 축포',
    backgroundColor: '#101d3b',
    secondaryColor: '#f5c451',
    accentColor: '#ff6b57',
    patternId: 'sunburst',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: 'HAPPY 2027',
  },
  {
    id: 'korean-dancheong',
    name: '한국 전통 문양',
    subtitle: '오방색 단청 연꽃과 전통 격자 테두리',
    backgroundColor: '#1a4a44',
    secondaryColor: '#d9483b',
    accentColor: '#f2c14e',
    patternId: 'dancheong',
    fontFamily: '"Noto Serif KR", Georgia, serif',
    suggestedLogo: '丹靑 花火',
  },
  {
    id: 'minimal-studio',
    name: '미니멀',
    subtitle: '갤러리 오프화이트 종이와 모던 타이포그래피',
    backgroundColor: '#f4f2ec',
    secondaryColor: '#1d1f24',
    accentColor: '#d96b38',
    patternId: 'none',
    fontFamily: '"Pretendard Variable", sans-serif',
    suggestedLogo: 'STUDIO 01',
  },
];

export const STICKER_LIBRARY: StickerLibraryOption[] = [
  { id: 'star', emoji: '★', label: '황금 별', accentColor: '#ffd166' },
  { id: 'sparkle', emoji: '✦', label: '빛나는 섬광', accentColor: '#fff2a6' },
  { id: 'year2027', emoji: '2027', label: '2027 에디션', accentColor: '#f5c451' },
  { id: 'heart', emoji: '♥', label: '하트 배지', accentColor: '#ff5c8a' },
  { id: 'moon', emoji: '☾', label: '초승달', accentColor: '#b8d8ff' },
  { id: 'flower', emoji: '✿', label: '꽃 문양', accentColor: '#ff9ec4' },
  { id: 'bok', emoji: '복', label: '전통 복(福)', accentColor: '#e63946' },
  { id: 'han', emoji: '한', label: '한국 공방', accentColor: '#2a9d8f' },
  { id: 'bolt', emoji: '⚡', label: '스파크', accentColor: '#38f2ff' },
  { id: 'snow', emoji: '❄', label: '눈꽃', accentColor: '#cfe8ff' },
  { id: 'crown', emoji: '♛', label: '프리미엄 왕관', accentColor: '#f7c948' },
  { id: 'sun', emoji: '☀', label: '해돋이', accentColor: '#ff9642' },
];

export const FIREWORK_TYPE_INFO: Record<
  FireworkType,
  { name: string; subtitle: string; badge: string }
> = {
  rocket: {
    name: '로켓형',
    subtitle: '우아한 궤적으로 솟아올라 상공에서 화려하게 개화하는 클래식 폭죽',
    badge: 'SKY ROCKET',
  },
  fountain: {
    name: '분수형',
    subtitle: '해변 위에서 다채로운 빛줄기와 금빛 불티를 풍성하게 뿜어내는 분수 폭죽',
    badge: 'FOUNTAIN',
  },
  grand: {
    name: '대형 연발형',
    subtitle: '3단계 피날레 연출로 밤바다 전체를 압도하는 프리미엄 멀티 케이크 폭죽',
    badge: 'GRAND FINALE',
  },
};

export const SURFACE_FINISH_INFO: Record<
  SurfaceFinish,
  { name: string; subtitle: string; roughness: number; metalness: number }
> = {
  kraft: {
    name: '크라프트 종이',
    subtitle: '따뜻한 공방 감성의 자연스러운 종이 질감',
    roughness: 0.88,
    metalness: 0.02,
  },
  matte: {
    name: '매트 코팅',
    subtitle: '차분하고 고급스러운 무광 아트지 마감',
    roughness: 0.72,
    metalness: 0.05,
  },
  glossy: {
    name: '글로시 광택',
    subtitle: '조명을 반사하는 선명한 유광 라미네이트',
    roughness: 0.26,
    metalness: 0.12,
  },
  metallic: {
    name: '메탈릭 포일',
    subtitle: '화려하게 빛나는 프리미엄 금속박 마감',
    roughness: 0.3,
    metalness: 0.72,
  },
};

export const SIZE_PRESET_INFO: Record<
  SizePreset,
  { name: string; scale: number; subtitle: string }
> = {
  compact: { name: '콤팩트', scale: 0.86, subtitle: '아담하고 섬세한 휴대용 사이즈' },
  standard: { name: '스탠다드', scale: 1.0, subtitle: '가장 균형 잡힌 표준 공방 사이즈' },
  grand: { name: '그랜드', scale: 1.18, subtitle: '존재감 넘치는 대형 쇼케이스 사이즈' },
};

export const PACKAGING_FONTS: { id: string; name: string; value: string }[] = [
  { id: 'serif', name: '명조 클래식', value: '"Noto Serif KR", Georgia, serif' },
  { id: 'sans', name: '모던 고딕', value: '"Pretendard Variable", sans-serif' },
  { id: 'display', name: '빈티지 세리프', value: 'Georgia, "Times New Roman", serif' },
  { id: 'mono', name: '스튜디오 모노', value: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
];

export function isRainbowColor(color: string): boolean {
  return color === RAINBOW_COLOR_TOKEN;
}

export function getColorCss(color: string): string {
  if (isRainbowColor(color)) {
    return 'conic-gradient(from 0deg, #ff385c, #ff8528, #ffe14d, #32e88c, #3b9eff, #b366ff, #ff385c)';
  }
  const found = FIREWORK_COLORS.find((c) => c.hex.toLowerCase() === color.toLowerCase());
  return found?.swatch ?? color;
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toByte = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function resolveColorHex(color: string, phase = 0): string {
  if (isRainbowColor(color)) {
    return hslToHex((phase * 360) % 360, 0.95, 0.62);
  }
  return color.startsWith('#') ? color : '#ffd15c';
}

function clampScore(value: number): number {
  return Math.round(Math.max(45, Math.min(100, value)));
}

function parseHexToHue(hex: string): number {
  if (!hex.startsWith('#') || hex.length < 7) return 45;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
}

export function evaluateFirework(product: FireworkProduct): FireworkScore {
  const fx = product.visualEffectSettings;
  const matCount = product.virtualMaterialIds.length;
  const colors = product.colors.length > 0 ? product.colors : ['#ffd15c'];

  // 1. 아름다움 (Beauty): luminous balance, trail elegance, material richness
  const brightnessScore = 100 - Math.abs(fx.brightness - 1.15) * 42;
  const densityScore = 68 + Math.min(1.4, fx.particleDensity) * 22;
  const trailScore = 66 + Math.min(1.4, fx.trailLength) * 24;
  const beauty = clampScore(
    brightnessScore * 0.34 +
      densityScore * 0.3 +
      trailScore * 0.24 +
      Math.min(4, matCount) * 3.5,
  );

  // 2. 색상 조화 (Color Harmony): balanced palette (2-4 colors or rainbow) + color transition
  const hasRainbow = colors.some(isRainbowColor);
  let paletteScore = 74;
  if (hasRainbow) {
    paletteScore = 90 + (colors.length >= 2 ? 4 : 0);
  } else if (colors.length === 1) {
    paletteScore = 76;
  } else if (colors.length >= 2 && colors.length <= 4) {
    const hues = colors.map(parseHexToHue);
    let maxDiff = 0;
    for (let i = 0; i < hues.length; i++) {
      for (let j = i + 1; j < hues.length; j++) {
        const raw = Math.abs(hues[i] - hues[j]);
        const diff = Math.min(raw, 360 - raw);
        if (diff > maxDiff) maxDiff = diff;
      }
    }
    // Reward both harmonious analogous (25-75°) and vibrant complementary (120-180°)
    const contrastBonus = maxDiff >= 25 ? Math.min(16, 8 + (maxDiff / 180) * 10) : 5;
    paletteScore = 78 + contrastBonus;
  } else {
    paletteScore = 82;
  }
  const colorHarmony = clampScore(paletteScore + fx.colorTransition * 10);

  // 3. 패턴 표현력 (Pattern Clarity)
  const patternBase: Record<FireworkPattern, number> = {
    circle: 82,
    ring: 85,
    star: 89,
    heart: 90,
    flower: 91,
    willow: 92,
    spiral: 90,
    smile: 88,
    custom: product.customPatternPoints.length >= 12 ? 95 : 78,
  };
  const spreadSweetSpot = 10 - Math.abs(fx.visualSpread - 1.1) * 12;
  const patternClarity = clampScore(
    patternBase[product.pattern] + spreadSweetSpot * 0.5 + (fx.particleDensity - 0.8) * 8,
  );

  // 4. 연출 완성도 (Showmanship)
  const typeBonus =
    product.fireworkType === 'grand' ? 12 : product.fireworkType === 'rocket' ? 8 : 9;
  const sizeBonus =
    product.sizePreset === 'grand' ? 5 : product.sizePreset === 'standard' ? 3 : 2;
  const showmanship = clampScore(
    68 +
      typeBonus +
      sizeBonus +
      fx.sparkleIntensity * 9 +
      fx.animationDuration * 7 +
      Math.min(3, matCount) * 2.5,
  );

  // 5. 포장 디자인 (Packaging Design)
  const pkg = product.packagingDesign;
  const hasCustomName = pkg.productName.trim().length >= 2;
  const hasBrand = pkg.brandName.trim().length >= 2;
  const stickerCount = pkg.stickers.length;
  const stickerBonus =
    stickerCount === 0
      ? 2
      : stickerCount <= 4
        ? 6 + stickerCount * 2.5
        : Math.max(8, 16 - (stickerCount - 4) * 2);
  const finishBonus =
    product.surfaceFinish === 'metallic' || product.surfaceFinish === 'glossy' ? 6 : 4;
  const customImageBonus = pkg.customImage ? 8 : 0;
  const packagingDesign = clampScore(
    67 +
      (hasCustomName ? 7 : 0) +
      (hasBrand ? 5 : 0) +
      stickerBonus +
      finishBonus +
      customImageBonus,
  );

  // 6. 독창성 (Originality)
  const isDefaultName = product.name.trim() === '2027 GOLDEN NIGHT';
  const uniqueMaterials = new Set(product.virtualMaterialIds).size;
  const patternOriginality =
    product.pattern === 'custom'
      ? 14
      : product.pattern === 'spiral' || product.pattern === 'flower' || product.pattern === 'smile'
        ? 9
        : 6;
  const seedNudge = ((product.visualEffectSettings.randomSeed % 5) - 2) * 0.6;
  const originality = clampScore(
    69 +
      (isDefaultName ? 2 : 7) +
      uniqueMaterials * 3.5 +
      patternOriginality +
      (pkg.stickers.length > 0 ? 4 : 0) +
      (pkg.customImage ? 6 : 0) +
      seedNudge,
  );

  const total = Math.round(
    beauty * 0.22 +
      colorHarmony * 0.16 +
      patternClarity * 0.18 +
      showmanship * 0.18 +
      packagingDesign * 0.14 +
      originality * 0.12,
  );

  let grade: FireworkScore['grade'] = 'C';
  if (total >= 90) grade = 'S';
  else if (total >= 80) grade = 'A';
  else if (total >= 68) grade = 'B';

  const typeLabel = FIREWORK_TYPE_INFO[product.fireworkType].name;
  const patternLabel =
    FIREWORK_PATTERNS.find((p) => p.id === product.pattern)?.name ?? '시그니처';

  let comment = '';
  if (grade === 'S') {
    comment = `밤바다 전체를 숨죽이게 만든 마스터피스 ${typeLabel}! ${patternLabel} 실루엣과 정성스러운 포장 미학이 완벽한 조화를 이뤘습니다.`;
  } else if (grade === 'A') {
    comment = `우아한 색감과 선명한 ${patternLabel} 전개가 돋보이는 수작입니다. 공방 장인의 감각이 빛나는 멋진 ${typeLabel} 작품이에요.`;
  } else if (grade === 'B') {
    comment = `균형 잡힌 매력의 ${typeLabel} 불꽃입니다. 가상의 연출 재료나 스티커 디테일을 더하면 한층 화려한 명작이 될 거예요.`;
  } else {
    comment = `소박하고 담백한 매력을 지닌 첫걸음 작품입니다. 다채로운 색상 조합과 패턴 설정으로 나만의 개성을 더해보세요!`;
  }

  return {
    beauty,
    colorHarmony,
    patternClarity,
    showmanship,
    packagingDesign,
    originality,
    total,
    grade,
    comment,
  };
}
