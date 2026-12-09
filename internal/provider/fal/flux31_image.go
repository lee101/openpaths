package fal

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/openpaths/openpaths/internal/model"
)

const (
	flux31App          = "blackforestlabs/flux-3.1"
	flux31FastApp      = "blackforestlabs/flux-3.1/fast"
	flux31MaxRefImages = 10
)

var flux31AspectRatios = map[string]bool{
	"auto": true,
	"21:9": true, "2:1": true, "16:9": true, "3:2": true, "7:5": true,
	"4:3": true, "5:4": true, "1:1": true, "4:5": true, "3:4": true,
	"5:7": true, "2:3": true, "9:16": true, "1:2": true,
}

func isFlux31ImageModel(modelID string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(modelID)), flux31App+"/")
}

// flux31ImageInput selects the FLUX 3.1 text-to-image or edit-image endpoint
// (for either standard quality or fast mode) based on whether reference images
// were supplied, and builds the native fal payload.
func flux31ImageInput(req *model.ImageGenerationRequest) (string, map[string]any, error) {
	prompt := strings.TrimSpace(req.Prompt)
	if prompt == "" {
		return "", nil, fmt.Errorf("prompt is required")
	}

	fast := strings.Contains(strings.ToLower(req.Model), "/fast/")
	base := flux31App
	if fast {
		base = flux31FastApp
	}

	resolution := strings.ToLower(strings.TrimSpace(req.Resolution))
	if resolution == "" {
		resolution = flux31ResolutionFromSize(req.Size)
	}
	if resolution == "" {
		resolution = "1k"
	}
	switch resolution {
	case "1k", "2k", "4k":
	default:
		return "", nil, fmt.Errorf("resolution must be 1k, 2k, or 4k")
	}
	req.Resolution = resolution

	aspect := strings.ToLower(strings.TrimSpace(req.AspectRatio))
	if aspect == "" {
		aspect = "auto"
	}
	if !flux31AspectRatios[aspect] {
		return "", nil, fmt.Errorf("aspect_ratio must be one of auto, 21:9, 2:1, 16:9, 3:2, 7:5, 4:3, 5:4, 1:1, 4:5, 3:4, 5:7, 2:3, 9:16, 1:2")
	}

	outputFormat := strings.ToLower(strings.TrimSpace(req.OutputFormat))
	if outputFormat == "" || outputFormat == "jpg" {
		outputFormat = "jpeg"
	}
	if outputFormat != "jpeg" && outputFormat != "png" {
		return "", nil, fmt.Errorf("output_format must be jpeg or png")
	}

	body := map[string]any{
		"prompt":        prompt,
		"resolution":    resolution,
		"aspect_ratio":  aspect,
		"output_format": outputFormat,
	}

	if req.EnablePromptExpansion != nil {
		body["enable_prompt_expansion"] = *req.EnablePromptExpansion
	}
	if tol := strings.TrimSpace(req.SafetyTolerance); tol != "" {
		n, err := strconv.Atoi(tol)
		if err != nil || n < 0 || n > 6 {
			return "", nil, fmt.Errorf("safety_tolerance must be an integer between 0 and 6")
		}
		body["safety_tolerance"] = n
	}

	refs := falReferenceImageURLs(req)
	if len(refs) > 0 {
		if len(refs) > flux31MaxRefImages {
			return "", nil, fmt.Errorf("FLUX 3.1 edit supports at most %d reference images", flux31MaxRefImages)
		}
		body["image_urls"] = refs
		return base + "/edit-image", body, nil
	}

	return base + "/text-to-image", body, nil
}

func flux31ResolutionFromSize(size string) string {
	s := strings.ToLower(strings.TrimSpace(size))
	switch s {
	case "1k", "1024x1024":
		return "1k"
	case "2k", "2048x2048":
		return "2k"
	case "4k", "4096x4096":
		return "4k"
	default:
		return ""
	}
}
