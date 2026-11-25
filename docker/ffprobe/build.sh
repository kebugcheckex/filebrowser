#!/bin/sh
# Builds the minimal, static ffprobe that the Docker images ship for the
# audio and video details of the properties dialog. It runs on the build
# platform and cross-compiles for the target one with tonistiigi/xx, so the
# release does not compile FFmpeg under emulation.
#
# Only what describing a file needs is compiled in: the demuxers of common
# audio and video containers, the parsers, the decoders that fill in the
# profile, pixel format and channel layout, and the fd protocol, the one the
# server reads through. There is no network, no device, no filter, and none
# of the demuxers that open other files (hls, dash, concat, image2, imf).
# Keep DEMUXERS in step with ffprobeFormats in files/details/ffprobe.go.
set -eu

FFMPEG_VERSION=8.0.1
# Also published in Alpine's aports, community/ffmpeg/APKBUILD, as sha512.
FFMPEG_SHA256=05ee0b03119b45c0bdb4df654b96802e909e0a752f72e4fe3794f487229e5a41

DEMUXERS=mov,matroska,avi,asf,flv,live_flv,mpegts,mpegps,mpegvideo,m4v,h264,hevc,vvc,obu,ivf,mp3,aac,ac3,eac3,dts,dtshd,truehd,mlp,flac,ogg,wav,w64,aiff,ape,wv,tta,mpc,mpc8,amr,amrnb,amrwb,au,caf,dsf,iff,rm,mxf,nut,gxf,dv,wtv,yuv4mpegpipe,xwma,loas,tak,voc
DECODERS=h264,hevc,vp8,vp9,av1,mpeg4,mpeg1video,mpeg2video,msmpeg4v3,wmv2,wmv3,vc1,theora,prores,dnxhd,mjpeg,png,aac,aac_latm,mp3,mp3float,mp2,ac3,eac3,dca,truehd,mlp,opus,vorbis,flac,alac,wmav2,wmapro,amrnb,amrwb,ape,wavpack,tta

cd /tmp
wget -q -O ffmpeg.tar.xz "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz"
echo "$FFMPEG_SHA256  ffmpeg.tar.xz" | sha256sum -c -
tar -xJf ffmpeg.tar.xz
cd "ffmpeg-$FFMPEG_VERSION"

xx-clang --setup-target-triple
./configure \
  --enable-cross-compile --target-os=linux --arch="$(xx-info march)" \
  --cc=xx-clang --cxx=xx-clang++ --host-cc=clang \
  --ar=llvm-ar --nm=llvm-nm --ranlib=llvm-ranlib --strip=llvm-strip \
  --pkg-config=false \
  --enable-static --disable-shared --extra-ldflags=-static \
  --disable-autodetect --disable-everything --disable-network \
  --disable-doc --disable-debug --disable-asm \
  --disable-programs --enable-ffprobe \
  --disable-avdevice --disable-avfilter --disable-swscale --disable-swresample \
  --enable-protocol=fd \
  --enable-parsers \
  --enable-demuxer="$DEMUXERS" \
  --enable-decoder="$DECODERS" \
  >/tmp/configure.log || { tail -50 ffbuild/config.log; exit 1; }
make -j"$(nproc)" ffprobe >/dev/null
llvm-strip ffprobe
xx-verify --static ffprobe
install -D -m 0755 ffprobe /out/ffprobe
