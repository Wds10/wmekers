import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ShoppingCart, Check, Download, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { formatArs, formatUsd, getPreviewUrl } from '../config/storeConfig';
import { DEMO_MODELS } from '../config/demoModels';

export default function Marketplace() {
    const { t } = useLanguage();
    const { addItem, hasItem, openCart } = useCart();

    const [models, setModels] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
    const [priceFilter, setPriceFilter] = useState<'ALL' | 'FREE' | 'PAID'>('ALL');

    useEffect(() => {
        fetchModels();
    }, []);

    const fetchModels = async () => {
        setLoading(true);
        const { data, error } = await supabase
            .from('models')
            .select('*, profiles(full_name)')
            .order('created_at', { ascending: false });

        if (error) {
            console.error(error);
            setModels(DEMO_MODELS);
        } else if (!data || data.length === 0) {
            setModels(DEMO_MODELS);
        } else {
            setModels(data);
        }
        setLoading(false);
    };

    const categories = useMemo(() => {
        const set = new Set<string>();
        models.forEach((m) => {
            if (m.category) set.add(m.category);
        });
        return ['ALL', ...Array.from(set)];
    }, [models]);

    const filteredModels = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return models.filter((m) => {
            const matchesSearch =
                !q ||
                (m.title || '').toLowerCase().includes(q) ||
                (m.description || '').toLowerCase().includes(q) ||
                (m.category || '').toLowerCase().includes(q);
            const matchesCategory = selectedCategory === 'ALL' || m.category === selectedCategory;
            const matchesPrice =
                priceFilter === 'ALL' ||
                (priceFilter === 'FREE' && Number(m.price) === 0) ||
                (priceFilter === 'PAID' && Number(m.price) > 0);
            return matchesSearch && matchesCategory && matchesPrice;
        });
    }, [models, searchTerm, selectedCategory, priceFilter]);

    const premiumModels = filteredModels.filter((m) => Number(m.price) > 0);
    const freeModels = filteredModels.filter((m) => Number(m.price) === 0);

    const handleCardCartClick = (e: React.MouseEvent, model: any) => {
        e.preventDefault();
        e.stopPropagation();
        if (hasItem(model.id)) {
            openCart();
        } else {
            addItem({
                id: model.id,
                title: model.title,
                price: Number(model.price),
                preview_path: model.preview_path,
                category: model.category,
                license: model.license,
                file_path: model.file_path,
            });
        }
    };

    const ModelGrid = ({ list }: { list: any[] }) => (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {list.map((model) => {
                const thumb = getPreviewUrl(model.preview_path);
                const inCart = hasItem(model.id);
                const isFree = Number(model.price) === 0;

                return (
                    <Link
                        to={`/model/${model.id}`}
                        key={model.id}
                        className="group bg-surface/60 backdrop-blur-sm rounded-2xl overflow-hidden border border-white/10 hover:border-primary/60 transition-all hover:shadow-xl hover:shadow-primary/10 hover:-translate-y-1 flex flex-col"
                    >
                        <div className="aspect-[4/3] bg-black/50 relative overflow-hidden">
                            {thumb ? (
                                <img
                                    src={thumb}
                                    alt={model.title}
                                    loading="lazy"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center bg-gray-900 text-gray-500 text-sm">
                                    Sin vista previa
                                </div>
                            )}

                            <div className="absolute top-2.5 right-2.5 bg-black/75 backdrop-blur-md px-2.5 py-1 rounded-lg text-xs font-bold border border-white/15">
                                {isFree ? (
                                    <span className="text-emerald-400">{t.product.free}</span>
                                ) : (
                                    <span className="text-white">{formatArs(Number(model.price))}</span>
                                )}
                            </div>

                            {model.category && (
                                <div className="absolute bottom-2.5 left-2.5 bg-black/60 backdrop-blur-md px-2 py-0.5 rounded-md text-[11px] text-gray-200 border border-white/10">
                                    {model.category}
                                </div>
                            )}
                        </div>

                        <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                            <div>
                                <h3 className="font-bold text-base leading-snug line-clamp-2 group-hover:text-primary transition-colors">
                                    {model.title}
                                </h3>
                                <p className="text-xs text-gray-400 mt-1 truncate">
                                    {model.profiles?.full_name || model.author_original || 'W3D Creator'}
                                </p>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5">
                                <span className="text-xs text-gray-400">
                                    {isFree ? 'STL / 3D' : formatUsd(Number(model.price))}
                                </span>

                                {isFree ? (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-2.5 py-1.5 rounded-lg border border-emerald-500/20">
                                        <Download size={14} />
                                        <span>Descargar</span>
                                    </span>
                                ) : (
                                    <button
                                        onClick={(e) => handleCardCartClick(e, model)}
                                        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg transition-all ${
                                            inCart
                                                ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                                                : 'bg-primary hover:bg-primary/90 text-white shadow shadow-primary/20'
                                        }`}
                                    >
                                        {inCart ? <Check size={14} /> : <ShoppingCart size={14} />}
                                        <span>{inCart ? 'En carrito' : 'Agregar'}</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    </Link>
                );
            })}
        </div>
    );

    return (
        <div className="space-y-8">
            {/* Hero banner */}
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-primary/20 via-surface/80 to-blue-900/20 p-6 md:p-10">
                <div className="max-w-2xl space-y-3">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary bg-primary/15 border border-primary/30 px-3 py-1 rounded-full">
                        <Sparkles size={13} />
                        <span>Tienda STL & Archivos 3D · Descarga inmediata</span>
                    </div>
                    <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight text-white">
                        Modelos 3D listos para imprimir
                    </h1>
                    <p className="text-sm md:text-base text-gray-300">
                        Elegí tus archivos STL, agregalos al carrito y pagá de forma automática con <strong>Mercado Pago</strong>. Al confirmarse el pago se habilita la descarga al instante en tu PC o celular.
                    </p>
                </div>
            </div>

            {/* Search & Filters */}
            <div className="bg-surface/40 p-4 rounded-2xl backdrop-blur-md border border-white/10 space-y-4">
                <div className="flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
                    <div className="relative flex-1 md:max-w-md">
                        <Search className="absolute left-3 top-2.5 text-gray-400" size={18} />
                        <input
                            type="text"
                            placeholder={t.marketplace.search || 'Buscar modelos 3D (ej: Pikachu, casco, soporte)...'}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full bg-black/40 border border-white/10 rounded-xl py-2 pl-10 pr-4 text-sm focus:border-primary focus:outline-none transition-colors"
                        />
                    </div>

                    <div className="flex items-center gap-1.5 bg-black/30 p-1 rounded-xl border border-white/5 self-start md:self-auto">
                        {(['ALL', 'PAID', 'FREE'] as const).map((opt) => (
                            <button
                                key={opt}
                                onClick={() => setPriceFilter(opt)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                                    priceFilter === opt
                                        ? 'bg-primary text-white shadow'
                                        : 'text-gray-400 hover:text-white'
                                }`}
                            >
                                {opt === 'ALL' ? 'Todos' : opt === 'PAID' ? 'Premium' : 'Gratis'}
                            </button>
                        ))}
                    </div>
                </div>

                {categories.length > 2 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {categories.map((cat) => (
                            <button
                                key={cat}
                                onClick={() => setSelectedCategory(cat)}
                                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap border transition-all ${
                                    selectedCategory === cat
                                        ? 'bg-white text-black border-white'
                                        : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'
                                }`}
                            >
                                {cat === 'ALL' ? 'Todas las categorías' : cat}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Catalog */}
            {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {Array.from({ length: 8 }).map((_, idx) => (
                        <div key={idx} className="h-72 rounded-2xl bg-white/5 animate-pulse border border-white/5" />
                    ))}
                </div>
            ) : (
                <div className="space-y-12">
                    {premiumModels.length > 0 && (
                        <section>
                            <h2 className="text-2xl font-bold mb-5 flex items-center gap-2.5">
                                <span className="w-1.5 h-7 bg-yellow-500 rounded-full shadow-[0_0_15px_rgba(234,179,8,0.5)]" />
                                <span className="text-yellow-400">Premium</span>
                                <span className="text-xs font-normal text-gray-500">({premiumModels.length})</span>
                            </h2>
                            <ModelGrid list={premiumModels} />
                        </section>
                    )}

                    {freeModels.length > 0 && (
                        <section>
                            <h2 className="text-2xl font-bold mb-5 flex items-center gap-2.5">
                                <span className="w-1.5 h-7 bg-emerald-500 rounded-full shadow-[0_0_15px_rgba(34,197,94,0.5)]" />
                                <span className="text-emerald-400">{t.marketplace.free_header || 'Gratis'}</span>
                                <span className="text-xs font-normal text-gray-500">({freeModels.length})</span>
                            </h2>
                            <ModelGrid list={freeModels} />
                        </section>
                    )}

                    {premiumModels.length === 0 && freeModels.length === 0 && (
                        <div className="text-center py-20 text-gray-500 border border-dashed border-white/10 rounded-2xl">
                            No se encontraron modelos con ese filtro.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
