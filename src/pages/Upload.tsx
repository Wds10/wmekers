import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { FileBox, ImageIcon, AlertCircle, Video, X } from 'lucide-react';

export default function UploadPage() {
    const navigate = useNavigate();
    const { user, profile } = useAuth();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [formData, setFormData] = useState({
        title: '',
        description: '',
        price: '',
        category: 'Characters',
        license: 'Standard',
    });

    const [modelFile, setModelFile] = useState<File | null>(null);
    const [previewImages, setPreviewImages] = useState<File[]>([]);
    const [videoFile, setVideoFile] = useState<File | null>(null);

    const handleAddPreviewImages = (files: FileList | null) => {
        if (!files || files.length === 0) return;
        const next = Array.from(files).filter((f) => f.type.startsWith('image/'));
        setPreviewImages((prev) => [...prev, ...next]);
    };

    const handleRemovePreviewImage = (index: number) => {
        setPreviewImages((prev) => prev.filter((_, i) => i !== index));
    };

    const handleUpload = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user || user.id !== profile?.id) return; // Basic check
        if (!modelFile) {
            setError("Please select a 3D model file.");
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const ts = Date.now();
            // 1. Upload Model File
            const modelPath = `${user.id}/${ts}_${modelFile.name.replace(/\s/g, '_')}`;
            const { error: modelError } = await supabase.storage
                .from('models')
                .upload(modelPath, modelFile);

            if (modelError) throw modelError;

            // 2. Upload Preview Images (Optional, multiple)
            const uploadedPreviewPaths: string[] = [];
            for (let i = 0; i < previewImages.length; i++) {
                const file = previewImages[i];
                const previewExt = file.name.split('.').pop();
                const pPath = `${user.id}/${ts}_${i}_preview.${previewExt}`;
                const { error: previewError } = await supabase.storage
                    .from('previews')
                    .upload(pPath, file);

                if (previewError) throw previewError;
                uploadedPreviewPaths.push(pPath);
            }

            // 3. Upload Video (Optional)
            let uploadedVideoPath: string | null = null;
            if (videoFile) {
                const vExt = videoFile.name.split('.').pop();
                const vPath = `${user.id}/${ts}_video.${vExt}`;
                const { error: videoError } = await supabase.storage
                    .from('previews')
                    .upload(vPath, videoFile);

                if (videoError) throw videoError;
                uploadedVideoPath = vPath;
            }

            // 4. Insert Database Record
            const { error: dbError } = await supabase.from('models').insert({
                seller_id: user.id,
                title: formData.title,
                description: formData.description,
                price: parseFloat(formData.price),
                category: formData.category,
                license: formData.license,
                file_path: modelPath,
                preview_path: uploadedPreviewPaths[0] || null,
                preview_paths: uploadedPreviewPaths,
                video_path: uploadedVideoPath
            });

            if (dbError) throw dbError;

            navigate('/market');
        } catch (err: any) {
            console.error(err);
            setError(err.message || "Failed to upload model.");
        } finally {
            setLoading(false);
        }
    };

    if (!user || profile?.role !== 'creator') {
        return (
            <div className="text-center py-20">
                <h2 className="text-2xl font-bold mb-4">Creator Access Required</h2>
                <p className="text-gray-400">Please register as a creator to upload models.</p>
            </div>
        );
    }

    return (
        <div className="max-w-2xl mx-auto py-8">
            <h1 className="text-3xl font-bold mb-8">Upload New Model</h1>

            {error && (
                <div className="bg-red-500/10 border border-red-500/50 text-red-500 p-4 rounded-lg mb-6 flex items-center space-x-2">
                    <AlertCircle size={20} />
                    <span>{error}</span>
                </div>
            )}

            <form onSubmit={handleUpload} className="space-y-6">
                {/* Basic Info */}
                <div className="bg-surface border border-white/10 rounded-xl p-6 space-y-4">
                    <h3 className="text-lg font-bold border-b border-white/10 pb-2 mb-4">Model Details</h3>

                    <div>
                        <label className="block text-sm font-medium text-gray-400 mb-1">Title</label>
                        <input
                            type="text"
                            required
                            value={formData.title}
                            onChange={e => setFormData({ ...formData, title: e.target.value })}
                            className="w-full bg-black/50 border border-white/10 rounded-lg p-2.5 text-white focus:border-primary focus:outline-none"
                            placeholder="e.g. Cyberpunk Character"
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-400 mb-1">Description</label>
                        <textarea
                            required
                            rows={4}
                            value={formData.description}
                            onChange={e => setFormData({ ...formData, description: e.target.value })}
                            className="w-full bg-black/50 border border-white/10 rounded-lg p-2.5 text-white focus:border-primary focus:outline-none"
                            placeholder="Describe your model..."
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-400 mb-1">Category</label>
                            <select
                                value={formData.category}
                                onChange={e => setFormData({ ...formData, category: e.target.value })}
                                className="w-full bg-black/50 border border-white/10 rounded-lg p-2.5 text-white focus:border-primary focus:outline-none"
                            >
                                <option>Characters</option>
                                <option>Vehicles</option>
                                <option>Environment</option>
                                <option>Props</option>
                                <option>Animals</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-400 mb-1">Price (USD)</label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                required
                                value={formData.price}
                                onChange={e => setFormData({ ...formData, price: e.target.value })}
                                className="w-full bg-black/50 border border-white/10 rounded-lg p-2.5 text-white focus:border-primary focus:outline-none"
                                placeholder="0.00"
                            />
                        </div>
                    </div>
                </div>

                {/* Files */}
                <div className="bg-surface border border-white/10 rounded-xl p-6 space-y-4">
                    <h3 className="text-lg font-bold border-b border-white/10 pb-2 mb-4">Assets</h3>

                    {/* Model File */}
                    <div className="border-2 border-dashed border-white/10 rounded-xl p-8 text-center hover:border-primary/50 transition-colors relative group">
                        <input
                            type="file"
                            accept=".stl,.obj,.fbx,.glb,.gltf,.3mf,.zip"
                            onChange={e => setModelFile(e.target.files?.[0] || null)}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <div className="flex flex-col items-center space-y-2 pointer-events-none">
                            <FileBox size={32} className={modelFile ? "text-primary" : "text-gray-500"} />
                            <div className="text-sm font-medium">
                                {modelFile ? modelFile.name : "Drop 3D Model File Here"}
                            </div>
                            <div className="text-xs text-gray-500">
                                STL, OBJ, FBX, GLB, 3MF, ZIP (Max 50MB)
                            </div>
                        </div>
                    </div>

                    {/* Preview Images (Multiple) */}
                    <div className="border-2 border-dashed border-white/10 rounded-xl p-8 text-center hover:border-primary/50 transition-colors relative group">
                        <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={e => {
                                handleAddPreviewImages(e.target.files);
                                e.target.value = '';
                            }}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <div className="flex flex-col items-center space-y-2 pointer-events-none">
                            <ImageIcon size={32} className={previewImages.length > 0 ? "text-primary" : "text-gray-500"} />
                            <div className="text-sm font-medium">
                                {previewImages.length > 0
                                    ? `${previewImages.length} imagen${previewImages.length === 1 ? '' : 'es'} seleccionada${previewImages.length === 1 ? '' : 's'} (clic para agregar más)`
                                    : "Drop Cover & Gallery Images (Optional)"}
                            </div>
                            <div className="text-xs text-gray-500">
                                JPG, PNG, WebP (Podés subir múltiples imágenes; la primera será la portada)
                            </div>
                        </div>
                    </div>

                    {previewImages.length > 0 && (
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                            {previewImages.map((file, idx) => (
                                <div key={`${file.name}-${idx}`} className="relative rounded-lg overflow-hidden border border-white/10 bg-black/40 aspect-square">
                                    <img
                                        src={URL.createObjectURL(file)}
                                        alt={file.name}
                                        className="w-full h-full object-cover"
                                    />
                                    {idx === 0 && (
                                        <span className="absolute bottom-1 left-1 bg-primary/90 text-[10px] font-bold px-1.5 py-0.5 rounded text-white">
                                            Portada
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => handleRemovePreviewImage(idx)}
                                        className="absolute top-1 right-1 bg-black/75 hover:bg-red-500 text-white rounded-full p-1 transition-colors"
                                        title="Quitar imagen"
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Optional Video */}
                    <div className="border-2 border-dashed border-white/10 rounded-xl p-6 text-center hover:border-primary/50 transition-colors relative group">
                        <input
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime"
                            onChange={e => setVideoFile(e.target.files?.[0] || null)}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <div className="flex flex-col items-center space-y-2 pointer-events-none">
                            <Video size={28} className={videoFile ? "text-primary" : "text-gray-500"} />
                            <div className="text-sm font-medium">
                                {videoFile ? videoFile.name : "Drop Preview Video (Optional)"}
                            </div>
                            <div className="text-xs text-gray-500">
                                MP4, WebM (Max 50MB)
                            </div>
                        </div>
                        {videoFile && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setVideoFile(null);
                                }}
                                className="relative z-10 mt-2 inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300"
                            >
                                <X size={12} /> Quitar video
                            </button>
                        )}
                    </div>
                </div>

                <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-primary hover:bg-primary/90 text-white font-bold py-4 rounded-xl transition-all disabled:opacity-50"
                >
                    {loading ? (
                        <div className="flex items-center justify-center space-x-2">
                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            <span>Uploading...</span>
                        </div>
                    ) : (
                        'Publish Model'
                    )}
                </button>
            </form>
        </div>
    );
}
