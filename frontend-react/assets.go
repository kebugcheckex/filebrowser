// Package frontendreact embeds the React UI that is served under /v2.
package frontendreact

import "embed"

//go:embed dist/*
var assets embed.FS

// Assets returns the built React UI. dist/.gitkeep is committed so the embed
// pattern matches on a clean tree.
func Assets() embed.FS {
	return assets
}
