-- Migration to add multiple preview images and optional video support to models table
ALTER TABLE public.models
ADD COLUMN IF NOT EXISTS preview_paths text[] DEFAULT '{}'::text[],
ADD COLUMN IF NOT EXISTS video_path text;
