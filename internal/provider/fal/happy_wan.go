package fal

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/openpaths/openpaths/internal/model"
)

const (
	happyWanApp        = "alibaba/happy-wan"
	happyWanMinSeconds = 2
	happyWanMaxSeconds = 45
)

var happyWanAspectRatios = map[string]bool{
	"adaptive": true, "21:9": true, "16:9": true, "4:3": true, "1:1": true, "3:4": true, "9:16": true,
}

func isHappyWanModel(modelID string) bool {
	return strings.HasPrefix(strings.ToLower(strings.TrimSpace(modelID)), happyWanApp+"/")
}

// happyWanVideoInput selects the appropriate Alibaba HappyWan endpoint from the
// request shape (edit/extend video, multi-modal reference-to-video, first/last
// frame image-to-video, or text-to-video) and builds the native fal payload.
func happyWanVideoInput(req *model.VideoGenerationRequest) (string, map[string]any, error) {
	prompt := strings.TrimSpace(req.Prompt)
	if prompt == "" {
		return "", nil, fmt.Errorf("prompt is required")
	}

	resolution := strings.ToLower(strings.TrimSpace(req.Resolution))
	switch resolution {
	case "":
		resolution = "720p"
	case "480p", "720p", "1080p":
	default:
		return "", nil, fmt.Errorf("resolution must be 480p, 720p, or 1080p")
	}
	req.Resolution = resolution

	audio := true
	if req.Audio != nil {
		audio = *req.Audio
	} else if req.GenerateAudio != nil {
		audio = *req.GenerateAudio
	}

	duration := 5
	if d := strings.ToLower(strings.TrimSpace(string(req.Duration))); d != "" && d != "auto" {
		n, err := strconv.Atoi(d)
		if err != nil || n < happyWanMinSeconds || n > happyWanMaxSeconds {
			return "", nil, fmt.Errorf("duration must be between %d and %d seconds", happyWanMinSeconds, happyWanMaxSeconds)
		}
		duration = n
	}

	aspect := strings.ToLower(strings.TrimSpace(req.AspectRatio))
	if aspect == "" || aspect == "auto" {
		aspect = "adaptive"
	}
	if !happyWanAspectRatios[aspect] {
		return "", nil, fmt.Errorf("aspect_ratio must be one of adaptive, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16")
	}

	body := map[string]any{
		"prompt":     prompt,
		"resolution": resolution,
		"audio":      audio,
	}
	if req.EnableSafetyChecker != nil {
		body["enable_safety_checker"] = *req.EnableSafetyChecker
	}

	videoURL := strings.TrimSpace(req.VideoURL)
	if videoURL == "" && req.Video != nil {
		videoURL = strings.TrimSpace(req.Video.URL)
	}

	refImages := nonEmptyStrings(req.ReferenceImageURLs)
	if len(refImages) == 0 && strings.TrimSpace(req.ReferenceImageURL) != "" {
		refImages = []string{strings.TrimSpace(req.ReferenceImageURL)}
	}
	refVideos := nonEmptyStrings(req.ReferenceVideoURLs)
	if len(refVideos) == 0 {
		refVideos = nonEmptyStrings(req.VideoURLs)
	}
	refAudios := nonEmptyStrings(req.ReferenceAudioURLs)
	if len(refAudios) == 0 {
		refAudios = nonEmptyStrings(req.AudioURLs)
	}
	if len(refAudios) == 0 && strings.TrimSpace(req.AudioURL) != "" {
		refAudios = []string{strings.TrimSpace(req.AudioURL)}
	}

	// 1. Video-to-video: extend or edit
	if videoURL != "" {
		body["video_url"] = videoURL
		op := strings.ToLower(strings.TrimSpace(req.Operation))
		if op == "extend" || op == "extension" || strings.HasSuffix(strings.ToLower(req.Model), "/extend-video") {
			body["duration"] = duration
			if len(refVideos) > 0 {
				body["reference_video_urls"] = refVideos
			}
			return happyWanApp + "/extend-video", body, nil
		}
		if len(refImages) > 0 {
			body["reference_image_urls"] = refImages
		}
		if len(refVideos) > 0 {
			body["reference_video_urls"] = refVideos
		}
		if len(refAudios) > 0 {
			body["reference_audio_urls"] = refAudios
		}
		return happyWanApp + "/edit-video", body, nil
	}

	body["duration"] = duration
	body["aspect_ratio"] = aspect

	// 2. Multi-modal reference-to-video
	if len(refImages) > 0 || len(refVideos) > 0 || len(refAudios) > 0 {
		if len(refImages) > 0 {
			body["reference_image_urls"] = refImages
		}
		if len(refVideos) > 0 {
			body["reference_video_urls"] = refVideos
		}
		if len(refAudios) > 0 {
			body["reference_audio_urls"] = refAudios
		}
		return happyWanApp + "/reference-to-video", body, nil
	}

	// 3. First / last frame image-to-video
	startURL := strings.TrimSpace(req.StartImageURL)
	if startURL == "" {
		startURL = strings.TrimSpace(req.ImageURL)
	}
	if startURL == "" && len(req.ImageURLs) > 0 {
		startURL = strings.TrimSpace(req.ImageURLs[0])
	}
	endURL := strings.TrimSpace(req.EndImageURL)
	if startURL != "" || endURL != "" {
		if startURL != "" {
			body["start_image_url"] = startURL
		}
		if endURL != "" {
			body["end_image_url"] = endURL
		}
		return happyWanApp + "/image-to-video", body, nil
	}

	// 4. Text-to-video
	return happyWanApp + "/text-to-video", body, nil
}

func nonEmptyStrings(items []string) []string {
	var out []string
	for _, s := range items {
		if t := strings.TrimSpace(s); t != "" {
			out = append(out, t)
		}
	}
	return out
}
