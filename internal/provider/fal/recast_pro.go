package fal

import (
	"fmt"
	"strings"

	"github.com/openpaths/openpaths/internal/model"
)

const recastProModelID = "fal-ai/recast-pro"

// recastProInput validates and builds the native payload for fal-ai/recast-pro.
// Source video must be 5–30 seconds with 1–2 reference person images.
func recastProInput(req *model.VideoGenerationRequest) (map[string]any, error) {
	video := strings.TrimSpace(req.VideoURL)
	if video == "" && req.Video != nil {
		video = strings.TrimSpace(req.Video.URL)
	}
	if video == "" && len(req.VideoURLs) > 0 {
		video = strings.TrimSpace(req.VideoURLs[0])
	}
	if video == "" {
		return nil, fmt.Errorf("video_url is required for Recast Pro")
	}

	refs := nonEmptyStrings(req.ReferenceImageURLs)
	if len(refs) == 0 {
		refs = nonEmptyStrings(req.ImageURLs)
	}
	if len(refs) == 0 && strings.TrimSpace(req.ImageURL) != "" {
		refs = []string{strings.TrimSpace(req.ImageURL)}
	}
	if len(refs) == 0 && strings.TrimSpace(req.ReferenceImageURL) != "" {
		refs = []string{strings.TrimSpace(req.ReferenceImageURL)}
	}
	if len(refs) < 1 || len(refs) > 2 {
		return nil, fmt.Errorf("Recast Pro requires 1 or 2 reference person image URLs")
	}

	resolution := strings.ToLower(strings.TrimSpace(req.Resolution))
	switch resolution {
	case "":
		resolution = "720p"
	case "480p", "720p", "1080p":
	default:
		return nil, fmt.Errorf("Recast Pro resolution must be 480p, 720p, or 1080p")
	}
	req.Resolution = resolution

	input := map[string]any{
		"video_url":            video,
		"reference_image_urls": refs,
		"resolution":           resolution,
	}
	if prompt := strings.TrimSpace(req.Prompt); prompt != "" {
		if len(prompt) > 2000 {
			return nil, fmt.Errorf("prompt must be at most 2000 characters")
		}
		input["prompt"] = prompt
	}
	if req.KeepOriginalOutfit != nil {
		input["keep_original_outfit"] = *req.KeepOriginalOutfit
	}
	if req.EnableSafetyChecker != nil {
		input["enable_safety_checker"] = *req.EnableSafetyChecker
	}
	return input, nil
}
