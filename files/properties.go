package files

import (
	"errors"
	"mime"
	"os"
	"os/user"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/rules"
)

// Properties describes one item for the properties dialog: what the listing
// shows plus what a stat call adds. It never carries content, and for a
// folder it counts the children instead of describing them.
//
// A symbolic link is described by its target, as the listing does, with
// IsSymlink set and Symlink saying where it points.
type Properties struct {
	Path       string           `json:"path"`
	Name       string           `json:"name"`
	IsDir      bool             `json:"isDir"`
	IsSymlink  bool             `json:"isSymlink"`
	Type       string           `json:"type"`
	MIME       string           `json:"mime,omitempty"`
	Size       int64            `json:"size"`
	SizeOnDisk *int64           `json:"sizeOnDisk,omitempty"`
	Modified   time.Time        `json:"modified"`
	Created    *time.Time       `json:"created,omitempty"`
	Accessed   *time.Time       `json:"accessed,omitempty"`
	Changed    *time.Time       `json:"changed,omitempty"`
	Mode       os.FileMode      `json:"mode"`
	Links      uint64           `json:"links,omitempty"`
	Symlink    *SymlinkTarget   `json:"symlink,omitempty"`
	Owner      *Owner           `json:"owner,omitempty"`
	NumDirs    *int             `json:"numDirs,omitempty"`
	NumFiles   *int             `json:"numFiles,omitempty"`
	Resolution *ImageResolution `json:"resolution,omitempty"`
}

// SymlinkTarget says where a link points without disclosing anything
// outside the scope: the target is a scope-relative path, and only when it
// is inside the scope and visible to the user. The text of the link itself
// is never returned, because an absolute link names server paths.
type SymlinkTarget struct {
	Target       string `json:"target,omitempty"`
	OutsideScope bool   `json:"outsideScope,omitempty"`
	Broken       bool   `json:"broken,omitempty"`
}

// Owner is the owner of a file on the server. Names are left out when the
// server has no account for the id.
type Owner struct {
	UID   uint32 `json:"uid"`
	User  string `json:"user,omitempty"`
	GID   uint32 `json:"gid"`
	Group string `json:"group,omitempty"`
}

// PropertiesOptions are the options of NewProperties.
type PropertiesOptions struct {
	Fs      afero.Fs
	Path    string
	Checker rules.Checker
	// ReadHeader allows reading the first bytes of a file to find its type.
	ReadHeader bool
	// Owner includes the owner, which names accounts on the server.
	Owner bool
	// Resolution includes the size of an image, read from its content.
	Resolution bool
}

// NewProperties describes the item at opts.Path. An item the checker hides
// is reported as missing, as the listing leaves it out.
func NewProperties(opts *PropertiesOptions) (*Properties, error) {
	p := opts.Path
	if p == "" {
		p = "/"
	}
	if !opts.Checker.Check(p) {
		return nil, os.ErrNotExist
	}

	// The root of the scope is described as the folder it is, even when the
	// scope is configured through a symlink.
	lstat := lstatIfPossible
	if p == "/" {
		lstat = afero.Fs.Stat
	}
	linfo, err := lstat(opts.Fs, p)
	if err != nil {
		return nil, err
	}
	info := linfo
	isLink := IsSymlink(linfo.Mode())
	broken := false
	if isLink {
		target, err := opts.Fs.Stat(p)
		switch {
		case err == nil:
			info = target
		case errors.Is(err, os.ErrPermission):
			// A scoped fs refuses links that leave the scope. The listing
			// leaves those out, so there is nothing to describe.
			return nil, err
		default:
			broken = true
		}
	}

	props := &Properties{
		Path:      p,
		Name:      linfo.Name(),
		IsDir:     info.IsDir(),
		IsSymlink: isLink,
		Size:      info.Size(),
		Modified:  info.ModTime(),
		Mode:      info.Mode(),
	}
	// Do not expose the name of the root directory.
	if p == "/" {
		props.Name = ""
	}

	switch {
	case broken:
		props.Type = "invalid_link"
	case info.IsDir():
		if err := props.countChildren(opts); err != nil {
			return nil, err
		}
	case info.Mode().IsRegular():
		file := &FileInfo{
			Fs:        opts.Fs,
			Path:      p,
			Name:      props.Name,
			Extension: filepath.Ext(props.Name),
			Size:      info.Size(),
			Mode:      info.Mode(),
		}
		if err := file.detectType(true, false, opts.ReadHeader, opts.Resolution); err != nil {
			return nil, err
		}
		props.Type = file.Type
		props.MIME = mediaType(file.mimeType)
		props.Resolution = file.Resolution
	default:
		// Devices, sockets and pipes are not opened to sniff them.
		props.Type = "blob"
	}

	base := BasePath(opts.Fs)
	if base != nil {
		realPath := afero.FullBaseFsPath(base, p)
		if ext, ok := extendedStat(info, realPath, !broken); ok {
			props.setExtended(ext, opts.Owner)
		}
		if isLink {
			props.Symlink = linkTarget(base, p, broken, opts.Checker)
		}
	} else if isLink {
		props.Symlink = &SymlinkTarget{Broken: broken}
	}

	return props, nil
}

// countChildren counts the files and folders in the folder the way the
// listing does: hidden entries and links that leave the scope are left out,
// and a link counts as what it points to.
func (props *Properties) countChildren(opts *PropertiesOptions) error {
	dir, err := readDir(opts.Fs, props.Path)
	if err != nil {
		return err
	}
	dirs, files := 0, 0
	for _, f := range dir {
		fPath := path.Join(props.Path, f.Name())
		if !opts.Checker.Check(fPath) {
			continue
		}
		isDir := f.IsDir()
		if IsSymlink(f.Mode()) {
			target, err := opts.Fs.Stat(fPath)
			switch {
			case err == nil:
				isDir = target.IsDir()
			case errors.Is(err, os.ErrPermission):
				continue
			}
		}
		if isDir {
			dirs++
		} else {
			files++
		}
	}
	props.NumDirs, props.NumFiles = &dirs, &files
	return nil
}

func (props *Properties) setExtended(ext extStat, withOwner bool) {
	optionalTime := func(t time.Time) *time.Time {
		if t.IsZero() {
			return nil
		}
		return &t
	}
	props.Created = optionalTime(ext.created)
	props.Accessed = optionalTime(ext.accessed)
	props.Changed = optionalTime(ext.changed)
	if ext.hasBlocks && !props.IsDir {
		size := ext.blocks * 512
		props.SizeOnDisk = &size
	}
	props.Links = ext.links
	if withOwner && ext.hasOwner {
		owner := &Owner{UID: ext.uid, GID: ext.gid}
		if u, err := user.LookupId(strconv.FormatUint(uint64(ext.uid), 10)); err == nil {
			owner.User = u.Username
		}
		if g, err := user.LookupGroupId(strconv.FormatUint(uint64(ext.gid), 10)); err == nil {
			owner.Group = g.Name
		}
		props.Owner = owner
	}
}

// linkTarget resolves the link at p on disk and reports its target as a
// path inside the scope, or that it leaves the scope. A target the checker
// hides is left out, so a link cannot reveal the name of a hidden item.
func linkTarget(base *afero.BasePathFs, p string, broken bool, checker rules.Checker) *SymlinkTarget {
	if broken {
		return &SymlinkTarget{Broken: true}
	}
	root, err := filepath.EvalSymlinks(afero.FullBaseFsPath(base, "/"))
	if err != nil {
		return &SymlinkTarget{}
	}
	resolved, err := filepath.EvalSymlinks(afero.FullBaseFsPath(base, p))
	if err != nil {
		// It resolved through the fs a moment ago; it changed since.
		return &SymlinkTarget{Broken: true}
	}
	rel, err := filepath.Rel(root, resolved)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return &SymlinkTarget{OutsideScope: true}
	}
	target := path.Join("/", filepath.ToSlash(rel))
	if !checker.Check(target) {
		return &SymlinkTarget{}
	}
	return &SymlinkTarget{Target: target}
}

// mediaType drops the parameters of a MIME type, such as the charset.
func mediaType(mimeType string) string {
	if mimeType == "" {
		return ""
	}
	if parsed, _, err := mime.ParseMediaType(mimeType); err == nil {
		return parsed
	}
	return mimeType
}
