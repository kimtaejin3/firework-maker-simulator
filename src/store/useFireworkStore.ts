import { create } from 'zustand';
import {
  evaluateFirework,
  PACKAGING_TEMPLATES,
  VIRTUAL_MATERIALS,
} from '../data/catalog';
import {
  deleteProductFromStorage,
  getNextCollectionNumber,
  loadCollection,
  saveProductToStorage,
} from '../storage/collectionStorage';
import { soundEngine } from '../audio/soundEngine';
import type {
  AnalyticsEvent,
  AppStage,
  CameraMode,
  CustomPatternPoint,
  FireworkPattern,
  FireworkProduct,
  FireworkType,
  LaunchState,
  PackagingDesign,
  PackagingTemplateId,
  QualityTier,
  SizePreset,
  StickerItem,
  SurfaceFinish,
  VirtualMaterialId,
  VisualEffectSettings,
  WorkshopStep,
} from '../types/firework';

function detectInitialQualityTier(): QualityTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'medium';
  }
  const ua = navigator.userAgent || '';
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const cores = navigator.hardwareConcurrency || 4;
  const dpr = window.devicePixelRatio || 1;

  if (isMobile) {
    return cores >= 6 && dpr >= 2 ? 'medium' : 'low';
  }
  if (cores >= 8) return 'high';
  if (cores >= 4) return 'medium';
  return 'low';
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fw-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createDefaultProduct(collectionNumber = '#001'): FireworkProduct {
  const now = new Date().toISOString();
  return {
    id: generateId(),
    collectionNumber,
    name: '2027 GOLDEN NIGHT',
    brandName: 'TAESUN FIREWORKS',
    description: '밤바다를 수놓는 황금빛 불꽃',
    seriesName: 'SIGNATURE EDITION',
    creatorName: '공방 장인',
    fireworkType: 'rocket',
    sizePreset: 'standard',
    surfaceFinish: 'matte',
    baseColor: '#182442',
    virtualMaterialIds: ['golden-sparkle', 'twinkle-powder'],
    colors: ['#ffd15c', '#ff6ec7', '#3b9eff'],
    pattern: 'star',
    customPatternPoints: [],
    visualEffectSettings: {
      brightness: 1.15,
      particleDensity: 1.05,
      visualSpread: 1.05,
      trailLength: 1.12,
      sparkleIntensity: 0.95,
      animationDuration: 1.0,
      colorTransition: 0.45,
      randomSeed: 2027,
    },
    packagingDesign: {
      templateId: 'new-year',
      backgroundColor: '#101d3b',
      secondaryColor: '#f5c451',
      patternId: 'sunburst',
      productName: '2027 GOLDEN NIGHT',
      brandName: 'TAESUN FIREWORKS',
      fontFamily: '"Noto Serif KR", Georgia, serif',
      logoText: 'HAPPY 2027',
      stickers: [
        {
          id: 'default-star-1',
          emoji: '★',
          label: '황금 별',
          x: 0.34,
          y: 0.25,
          scale: 0.9,
          rotation: -8,
        },
        {
          id: 'default-spark-2',
          emoji: '✦',
          label: '빛나는 섬광',
          x: 0.66,
          y: 0.25,
          scale: 0.85,
          rotation: 12,
        },
      ],
      customImage: null,
    },
    thumbnail: null,
    launchSnapshot: null,
    score: null,
    createdAt: now,
    updatedAt: now,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface FireworkStore {
  stage: AppStage;
  workshopStep: WorkshopStep;
  currentProduct: FireworkProduct;
  wrapProgress: number;
  isWrapped: boolean;
  qualityTier: QualityTier;
  soundEnabled: boolean;
  hapticEnabled: boolean;
  cameraMode: CameraMode;
  slowMotion: boolean;
  uiHidden: boolean;
  launchState: LaunchState;
  launchCount: number;
  collection: FireworkProduct[];
  collectionLoaded: boolean;
  analyticsEvents: AnalyticsEvent[];

  // Navigation
  setStage: (stage: AppStage) => void;
  setWorkshopStep: (step: WorkshopStep) => void;

  // Product editing
  updateProduct: (patch: Partial<FireworkProduct>) => void;
  setFireworkType: (type: FireworkType) => void;
  setSizePreset: (size: SizePreset) => void;
  setSurfaceFinish: (finish: SurfaceFinish) => void;
  setBaseColor: (color: string) => void;
  toggleVirtualMaterial: (materialId: VirtualMaterialId) => void;
  setColors: (colors: string[]) => void;
  toggleColor: (hex: string) => void;
  setPattern: (pattern: FireworkPattern) => void;
  setCustomPatternPoints: (points: CustomPatternPoint[]) => void;
  updateVisualEffects: (patch: Partial<VisualEffectSettings>) => void;

  // Packaging
  updatePackaging: (patch: Partial<PackagingDesign>) => void;
  applyPackagingTemplate: (templateId: PackagingTemplateId) => void;
  addSticker: (sticker: Omit<StickerItem, 'id'>) => void;
  updateSticker: (id: string, patch: Partial<StickerItem>) => void;
  removeSticker: (id: string) => void;
  setWrapProgress: (progress: number) => void;
  completeWrap: () => void;
  resetWrap: () => void;

  // Launch & Camera & Results
  setCameraMode: (mode: CameraMode) => void;
  setSlowMotion: (slow: boolean) => void;
  setUiHidden: (hidden: boolean) => void;
  setLaunchState: (state: LaunchState) => void;
  triggerLaunch: () => void;
  setLaunchSnapshot: (dataUrl: string | null) => void;
  setThumbnail: (dataUrl: string | null) => void;
  evaluateCurrentProduct: () => FireworkProduct;

  // Settings
  setQualityTier: (tier: QualityTier) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setHapticEnabled: (enabled: boolean) => void;

  // Collection persistence
  hydrateCollection: () => Promise<void>;
  saveCurrentToCollection: () => Promise<FireworkProduct>;
  loadFromCollection: (id: string, targetStage?: AppStage) => void;
  duplicateFromCollection: (id: string) => Promise<void>;
  deleteFromCollection: (id: string) => Promise<void>;
  startNewFirework: (initialType?: FireworkType) => void;

  // Analytics
  trackEvent: (name: string, payload?: Record<string, unknown>) => void;
}

export const useFireworkStore = create<FireworkStore>((set, get) => ({
  stage: 'main',
  workshopStep: 'body',
  currentProduct: createDefaultProduct('#001'),
  wrapProgress: 0,
  isWrapped: false,
  qualityTier: detectInitialQualityTier(),
  soundEnabled: true,
  hapticEnabled: true,
  cameraMode: 'firstPerson',
  slowMotion: false,
  uiHidden: false,
  launchState: 'placing',
  launchCount: 0,
  collection: [],
  collectionLoaded: false,
  analyticsEvents: [],

  setStage: (stage) => {
    set({ stage });
    if (stage === 'launch') {
      set({ launchState: 'ready', uiHidden: false });
    }
    get().trackEvent('stage_changed', { stage });
  },

  setWorkshopStep: (workshopStep) => {
    set({ workshopStep });
    get().trackEvent('workshop_step_changed', { workshopStep });
  },

  updateProduct: (patch) =>
    set((state) => {
      const nextPackaging = { ...state.currentProduct.packagingDesign };
      if (patch.name !== undefined) {
        nextPackaging.productName = patch.name;
      }
      if (patch.brandName !== undefined) {
        nextPackaging.brandName = patch.brandName;
      }
      return {
        currentProduct: {
          ...state.currentProduct,
          ...patch,
          packagingDesign: patch.packagingDesign ?? nextPackaging,
          updatedAt: new Date().toISOString(),
        },
      };
    }),

  setFireworkType: (fireworkType) => {
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        fireworkType,
        updatedAt: new Date().toISOString(),
      },
    }));
    get().trackEvent('firework_type_selected', { fireworkType });
  },

  setSizePreset: (sizePreset) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        sizePreset,
        updatedAt: new Date().toISOString(),
      },
    })),

  setSurfaceFinish: (surfaceFinish) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        surfaceFinish,
        updatedAt: new Date().toISOString(),
      },
    })),

  setBaseColor: (baseColor) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        baseColor,
        updatedAt: new Date().toISOString(),
      },
    })),

  toggleVirtualMaterial: (materialId) => {
    set((state) => {
      const prevIds = state.currentProduct.virtualMaterialIds;
      const exists = prevIds.includes(materialId);
      const nextIds = exists
        ? prevIds.filter((id) => id !== materialId)
        : [...prevIds, materialId];

      const mat = VIRTUAL_MATERIALS.find((m) => m.id === materialId);
      const fx = { ...state.currentProduct.visualEffectSettings };
      if (mat) {
        const sign = exists ? -1 : 1;
        if (mat.effectBoost.brightness) {
          fx.brightness = clamp(fx.brightness + sign * mat.effectBoost.brightness, 0.4, 1.6);
        }
        if (mat.effectBoost.sparkleIntensity) {
          fx.sparkleIntensity = clamp(
            fx.sparkleIntensity + sign * mat.effectBoost.sparkleIntensity,
            0.0,
            1.5,
          );
        }
        if (mat.effectBoost.colorTransition) {
          fx.colorTransition = clamp(
            fx.colorTransition + sign * mat.effectBoost.colorTransition,
            0.0,
            1.0,
          );
        }
        if (mat.effectBoost.trailLength) {
          fx.trailLength = clamp(fx.trailLength + sign * mat.effectBoost.trailLength, 0.3, 1.6);
        }
        if (mat.effectBoost.particleDensity) {
          fx.particleDensity = clamp(
            fx.particleDensity + sign * mat.effectBoost.particleDensity,
            0.4,
            1.6,
          );
        }
      }

      return {
        currentProduct: {
          ...state.currentProduct,
          virtualMaterialIds: nextIds,
          visualEffectSettings: fx,
          updatedAt: new Date().toISOString(),
        },
      };
    });
    get().trackEvent('virtual_material_toggled', { materialId });
  },

  setColors: (colors) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        colors: colors.length > 0 ? colors.slice(0, 5) : ['#ffd15c'],
        updatedAt: new Date().toISOString(),
      },
    })),

  toggleColor: (hex) =>
    set((state) => {
      const current = state.currentProduct.colors;
      const exists = current.includes(hex);
      let next: string[];
      if (exists) {
        next = current.length > 1 ? current.filter((c) => c !== hex) : current;
      } else {
        next = current.length >= 5 ? [...current.slice(1), hex] : [...current, hex];
      }
      return {
        currentProduct: {
          ...state.currentProduct,
          colors: next,
          updatedAt: new Date().toISOString(),
        },
      };
    }),

  setPattern: (pattern) => {
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        pattern,
        updatedAt: new Date().toISOString(),
      },
    }));
    get().trackEvent('pattern_selected', { pattern });
  },

  setCustomPatternPoints: (customPatternPoints) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        customPatternPoints,
        pattern: customPatternPoints.length >= 3 ? 'custom' : state.currentProduct.pattern,
        updatedAt: new Date().toISOString(),
      },
    })),

  updateVisualEffects: (patch) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        visualEffectSettings: {
          ...state.currentProduct.visualEffectSettings,
          ...patch,
        },
        updatedAt: new Date().toISOString(),
      },
    })),

  updatePackaging: (patch) =>
    set((state) => {
      const nextDesign: PackagingDesign = {
        ...state.currentProduct.packagingDesign,
        ...patch,
      };
      return {
        currentProduct: {
          ...state.currentProduct,
          name: patch.productName !== undefined ? patch.productName : state.currentProduct.name,
          brandName:
            patch.brandName !== undefined ? patch.brandName : state.currentProduct.brandName,
          packagingDesign: nextDesign,
          updatedAt: new Date().toISOString(),
        },
      };
    }),

  applyPackagingTemplate: (templateId) => {
    const tpl = PACKAGING_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        baseColor: tpl.backgroundColor,
        packagingDesign: {
          ...state.currentProduct.packagingDesign,
          templateId: tpl.id,
          backgroundColor: tpl.backgroundColor,
          secondaryColor: tpl.secondaryColor,
          patternId: tpl.patternId,
          fontFamily: tpl.fontFamily,
          logoText: tpl.suggestedLogo,
        },
        updatedAt: new Date().toISOString(),
      },
    }));
    get().trackEvent('packaging_template_applied', { templateId });
  },

  addSticker: (sticker) => {
    const newSticker: StickerItem = {
      ...sticker,
      id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        packagingDesign: {
          ...state.currentProduct.packagingDesign,
          stickers: [...state.currentProduct.packagingDesign.stickers, newSticker],
        },
        updatedAt: new Date().toISOString(),
      },
    }));
    get().trackEvent('sticker_added', { emoji: sticker.emoji, label: sticker.label });
  },

  updateSticker: (id, patch) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        packagingDesign: {
          ...state.currentProduct.packagingDesign,
          stickers: state.currentProduct.packagingDesign.stickers.map((item) =>
            item.id === id ? { ...item, ...patch } : item,
          ),
        },
        updatedAt: new Date().toISOString(),
      },
    })),

  removeSticker: (id) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        packagingDesign: {
          ...state.currentProduct.packagingDesign,
          stickers: state.currentProduct.packagingDesign.stickers.filter((item) => item.id !== id),
        },
        updatedAt: new Date().toISOString(),
      },
    })),

  setWrapProgress: (progress) => {
    const clamped = clamp(progress, 0, 1);
    set({
      wrapProgress: clamped,
      isWrapped: clamped >= 0.99,
    });
  },

  completeWrap: () => {
    set({ wrapProgress: 1, isWrapped: true });
    get().trackEvent('packaging_wrapped');
  },

  resetWrap: () => set({ wrapProgress: 0, isWrapped: false }),

  setCameraMode: (cameraMode) => {
    set({ cameraMode });
    get().trackEvent('camera_mode_changed', { cameraMode });
  },

  setSlowMotion: (slowMotion) => {
    set({ slowMotion });
    get().trackEvent('slow_motion_toggled', { slowMotion });
  },

  setUiHidden: (uiHidden) => set({ uiHidden }),

  setLaunchState: (launchState) => set({ launchState }),

  triggerLaunch: () => {
    set((state) => ({
      launchState: 'launching',
      launchCount: state.launchCount + 1,
    }));
    const p = get().currentProduct;
    get().trackEvent('firework_launched', {
      type: p.fireworkType,
      pattern: p.pattern,
      colors: p.colors.length,
    });
  },

  setLaunchSnapshot: (launchSnapshot) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        launchSnapshot,
        updatedAt: new Date().toISOString(),
      },
    })),

  setThumbnail: (thumbnail) =>
    set((state) => ({
      currentProduct: {
        ...state.currentProduct,
        thumbnail,
        updatedAt: new Date().toISOString(),
      },
    })),

  evaluateCurrentProduct: () => {
    const current = get().currentProduct;
    const score = evaluateFirework(current);
    const updated: FireworkProduct = {
      ...current,
      score,
      updatedAt: new Date().toISOString(),
    };
    set({ currentProduct: updated });
    get().trackEvent('firework_evaluated', { total: score.total, grade: score.grade });
    return updated;
  },

  setQualityTier: (qualityTier) => {
    set({ qualityTier });
    get().trackEvent('quality_tier_changed', { qualityTier });
  },

  setSoundEnabled: (soundEnabled) => {
    soundEngine.setSoundEnabled(soundEnabled);
    set({ soundEnabled });
  },

  setHapticEnabled: (hapticEnabled) => {
    soundEngine.setHapticEnabled(hapticEnabled);
    set({ hapticEnabled });
  },

  hydrateCollection: async () => {
    const items = await loadCollection();
    const nextNum = getNextCollectionNumber(items);
    set((state) => {
      const currentExists = items.some((item) => item.id === state.currentProduct.id);
      return {
        collection: items,
        collectionLoaded: true,
        currentProduct: currentExists
          ? state.currentProduct
          : {
              ...state.currentProduct,
              collectionNumber: nextNum,
            },
      };
    });
  },

  saveCurrentToCollection: async () => {
    const state = get();
    const evaluated = state.currentProduct.score
      ? state.currentProduct
      : {
          ...state.currentProduct,
          score: evaluateFirework(state.currentProduct),
        };
    const existsInCollection = state.collection.some((item) => item.id === evaluated.id);
    const collectionNumber = existsInCollection
      ? evaluated.collectionNumber
      : getNextCollectionNumber(state.collection);

    const toSave: FireworkProduct = {
      ...evaluated,
      collectionNumber,
      updatedAt: new Date().toISOString(),
    };

    await saveProductToStorage(toSave);

    set((prev) => {
      const filtered = prev.collection.filter((item) => item.id !== toSave.id);
      return {
        currentProduct: toSave,
        collection: [toSave, ...filtered],
      };
    });

    get().trackEvent('product_saved_to_collection', {
      id: toSave.id,
      collectionNumber: toSave.collectionNumber,
      grade: toSave.score?.grade,
    });

    return toSave;
  },

  loadFromCollection: (id, targetStage = 'inspection') => {
    const found = get().collection.find((item) => item.id === id);
    if (!found) return;
    set({
      currentProduct: structuredClone(found),
      wrapProgress: 1,
      isWrapped: true,
      stage: targetStage,
      launchState: 'ready',
    });
    get().trackEvent('product_loaded_from_collection', { id, targetStage });
  },

  duplicateFromCollection: async (id) => {
    const state = get();
    const found = state.collection.find((item) => item.id === id);
    if (!found) return;
    const now = new Date().toISOString();
    const copy: FireworkProduct = {
      ...structuredClone(found),
      id: generateId(),
      collectionNumber: getNextCollectionNumber(state.collection),
      name: `${found.name} COPY`,
      packagingDesign: {
        ...structuredClone(found.packagingDesign),
        productName: `${found.packagingDesign.productName} COPY`,
      },
      createdAt: now,
      updatedAt: now,
    };
    await saveProductToStorage(copy);
    set((prev) => ({
      collection: [copy, ...prev.collection],
      currentProduct: copy,
      wrapProgress: 1,
      isWrapped: true,
    }));
    get().trackEvent('product_duplicated', { sourceId: id, newId: copy.id });
  },

  deleteFromCollection: async (id) => {
    await deleteProductFromStorage(id);
    set((state) => ({
      collection: state.collection.filter((item) => item.id !== id),
    }));
    get().trackEvent('product_deleted', { id });
  },

  startNewFirework: (initialType) => {
    const nextNum = getNextCollectionNumber(get().collection);
    const fresh = createDefaultProduct(nextNum);
    if (initialType) {
      fresh.fireworkType = initialType;
    }
    set({
      currentProduct: fresh,
      workshopStep: 'body',
      wrapProgress: 0,
      isWrapped: false,
      launchState: 'placing',
      slowMotion: false,
      uiHidden: false,
      stage: 'workshop',
    });
    get().trackEvent('new_firework_started', { initialType: fresh.fireworkType });
  },

  trackEvent: (name, payload) => {
    const event: AnalyticsEvent = {
      name,
      timestamp: new Date().toISOString(),
      payload,
    };
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug('[FireworkSim Analytics]', name, payload ?? {});
    }
    set((state) => ({
      analyticsEvents: [...state.analyticsEvents.slice(-199), event],
    }));
  },
}));
