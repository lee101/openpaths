export const RECAST_PRO_MODEL_ID = 'recast-pro';

export const RECAST_PRO_RATES = {
  '480p': 0.16,
  '720p': 0.28,
  '1080p': 0.48,
} as const;

export const RECAST_PRO_EXAMPLE = {
  sourceVideoUrl: '/video-gallery/recast-pro/source-video.mp4',
  sourcePosterUrl: '/video-gallery/recast-pro/source-poster.jpg',
  referenceImageUrl: '/video-gallery/recast-pro/reference-person.jpg',
  outputVideoUrl: '/video-gallery/recast-pro/output-video.mp4',
  outputPosterUrl: '/video-gallery/recast-pro/output-poster.jpg',
  resolution: '720p' as keyof typeof RECAST_PRO_RATES,
  keepOriginalOutfit: true,
  prompt: '',
};
