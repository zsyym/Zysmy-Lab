export interface HeroAsset {
  /** Public path to the photography asset */
  src: string;
  /** Alt text for decorative/contextual accessibility */
  alt: string;
  /** CSS object-position to keep optimal composition across desktop & mobile */
  position: string;
  /** Provenance & replacement note for the site owner */
  source: string;
  /** Whether the site owner may want to swap with a dedicated wide cover later */
  suggestedReplace?: boolean;
}

export const HERO_ASSETS: Record<
  "home" | "blog" | "apps" | "thoughts" | "gallery" | "friends" | "wall" | "about" | "resources",
  HeroAsset
> = {
  home: {
    src: "/images/album/%E5%9F%8E%E5%B8%82/IMG_9375.JPG",
    alt: "暮色蓝调时分的城市天际线与晚霞余晖",
    position: "center 58%",
    source: "仓库已有实拍（public/images/album/城市/IMG_9375.JPG，2133×1600）",
  },
  blog: {
    src: "/images/bg/IMG_9362.JPG",
    alt: "夜色中的灯火城市与江畔建筑",
    position: "center 48%",
    source: "仓库已有实拍（public/images/bg/IMG_9362.JPG，1320×1755，建议后续可按需替换为更宽横幅）",
    suggestedReplace: true,
  },
  apps: {
    src: "/images/album/%E5%9F%8E%E5%B8%82/IMG_9371.JPG",
    alt: "蓝调夜空下的现代建筑拱门轮廓",
    position: "center 24%",
    source: "仓库已有实拍（public/images/album/城市/IMG_9371.JPG，1290×1637，建议后续可按需替换为横幅建筑/桌面照）",
    suggestedReplace: true,
  },
  thoughts: {
    src: "/images/bg/IMG_9399.jpg",
    alt: "雨后路面水洼倒映树影与落叶",
    position: "center 50%",
    source: "仓库已有实拍（public/images/bg/IMG_9399.jpg，3230×1943）",
  },
  gallery: {
    src: "/images/album/%E5%9F%8E%E5%B8%82/IMG_9372.JPG",
    alt: "阳光穿过松影洒在金色寺墙与飞檐之上",
    position: "center 42%",
    source: "仓库已有实拍（public/images/album/城市/IMG_9372.JPG，2139×1600）",
  },
  friends: {
    src: "/images/album/%E5%9F%8E%E5%B8%82/IMG_9396.JPG",
    alt: "云层下辽阔宁静的海岸线与远岛",
    position: "center 32%",
    source: "仓库已有实拍（public/images/album/城市/IMG_9396.JPG，2133×1600）",
  },
  wall: {
    src: "/images/bg/back.jpg",
    alt: "暗夜水面旁的白色花枝",
    position: "center 45%",
    source: "仓库已有实拍（public/images/bg/back.jpg，2158×2713）",
  },
  about: {
    src: "/images/bg/back.jpg",
    alt: "暗夜水面旁的白色花枝",
    position: "center 40%",
    source: "仓库已有实拍（public/images/bg/back.jpg，2158×2713）",
  },
  resources: {
    src: "/images/bg/IMG_9362.JPG",
    alt: "城市夜景与建筑线条",
    position: "center 35%",
    source: "仓库已有实拍（public/images/bg/IMG_9362.JPG，1320×1755）",
  },
};
