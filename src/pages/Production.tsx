import React, { useState, useEffect } from 'react';
import Tesseract from 'tesseract.js';
import { Calculator, Package, ClipboardList, Plus, Trash2, Settings, Image as ImageIcon, Upload, X } from 'lucide-react';

interface Material {
    id: string;
    name: string;
    pricePerKg: number;
    color: string;
    type: string; // PLA, PETG, ABS, etc.
    stockKg: number;
}

interface Order {
    id: string;
    client: string;
    item: string;
    grams: number;
    materialId: string;
    price: number;
    cost: number;
    status: 'pending' | 'printing' | 'completed' | 'delivered';
    date: string;
}

export default function Production() {
    const [activeTab, setActiveTab] = useState<'calculator' | 'materials' | 'orders'>('calculator');
    
    // Default Data
    const [materials] = useState<Material[]>([
        { id: '1', name: 'Grilon3 PLA', pricePerKg: 15000, color: 'Black', type: 'PLA', stockKg: 2.5 },
        { id: '2', name: 'PrintaLot PETG', pricePerKg: 18000, color: 'White', type: 'PETG', stockKg: 1.2 },
    ]);
    
    const [orders, setOrders] = useState<Order[]>([
        { id: '1', client: 'Juan Perez', item: 'Mate Goku', grams: 120, materialId: '1', price: 8500, cost: 1800, status: 'pending', date: '2026-05-12' }
    ]);

    // Calculator State
    const [calcGrams, setCalcGrams] = useState<string | number>('');
    const [calcHours, setCalcHours] = useState<string | number>('');
    const [calcMinutes, setCalcMinutes] = useState<string | number>('');
    const [calcMaterialId, setCalcMaterialId] = useState<string>(materials[0]?.id || '');
    const [kwPrice, setKwPrice] = useState<string | number>(150); // Price per kWh
    const [printerPowerW, setPrinterPowerW] = useState<string | number>(300); // Average printer power consumption in Watts
    const [profitMargin, setProfitMargin] = useState<string | number>(100); // %

    // Calculated values
    const [materialCost, setMaterialCost] = useState(0);
    const [electricityCost, setElectricityCost] = useState(0);
    const [totalCost, setTotalCost] = useState(0);
    const [suggestedPrice, setSuggestedPrice] = useState(0);

    // Image Upload
    const [uploadedImage, setUploadedImage] = useState<string | null>(null);
    const [ocrStatus, setOcrStatus] = useState<string>('');

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onloadend = async () => {
                const imgData = reader.result as string;
                setUploadedImage(imgData);
                setOcrStatus('Analyzing image with AI...');
                
                try {
                    const result = await Tesseract.recognize(imgData, 'spa+eng');
                    const text = result.data.text.toLowerCase();
                    
                    let foundGrams = false;
                    let foundTime = false;

                    // Try to match grams: numbers followed by g, gr, etc
                    const gramMatch = text.match(/(\d+[.,]?\d*)\s*(g|gr|grams|gramos)/i);
                    if (gramMatch) {
                        setCalcGrams(gramMatch[1].replace(',', '.'));
                        foundGrams = true;
                    }

                    // Try to match time: 2h 15m format
                    const timeMatch = text.match(/(\d+)\s*h(?:ours|oras|r|rs)?\s*(\d+)\s*m(?:in|inutos|s)?/i);
                    if (timeMatch) {
                        setCalcHours(timeMatch[1]);
                        setCalcMinutes(timeMatch[2]);
                        foundTime = true;
                    } else {
                        // Maybe only minutes
                        const minMatch = text.match(/(\d+)\s*m(?:in|inutos|s)/i);
                        if (minMatch && !text.match(/(\d+)\s*h/i)) {
                             setCalcMinutes(minMatch[1]);
                             setCalcHours(0);
                             foundTime = true;
                        }
                    }

                    if (foundGrams || foundTime) {
                        setOcrStatus('Data extracted successfully!');
                    } else {
                        setOcrStatus('No clear values found. Please enter manually.');
                    }
                } catch(err) {
                    console.error("OCR Error: ", err);
                    setOcrStatus('Error scanning image.');
                }
            };
            reader.readAsDataURL(file);
        }
    };

    // Estado del Pedido Manual
    const [showNewOrderForm, setShowNewOrderForm] = useState(true);
    const [manualOrder, setManualOrder] = useState({ client: '', item: '', grams: 0, price: 0 });

    const handleManualOrderSave = () => {
        if (!manualOrder.client || !manualOrder.item) return;
        const newOrder: Order = {
            id: Date.now().toString(),
            client: manualOrder.client,
            item: manualOrder.item,
            grams: manualOrder.grams,
            materialId: materials[0]?.id || '',
            price: manualOrder.price,
            cost: (materials[0]?.pricePerKg / 1000) * manualOrder.grams || 0,
            status: 'pending',
            date: new Date().toISOString().split('T')[0]
        };
        setOrders([...orders, newOrder]);
        setShowNewOrderForm(false);
        setManualOrder({ client: '', item: '', grams: 0, price: 0 });
    };

    useEffect(() => {
        const material = materials.find(m => String(m.id) === String(calcMaterialId)) || materials[0];
        
        const g = Number(calcGrams) || 0;
        const h = Number(calcHours) || 0;
        const min = Number(calcMinutes) || 0;
        const kw = Number(kwPrice) || 0;
        const watts = Number(printerPowerW) || 0;
        const margin = Number(profitMargin) || 0;

        if (material && (g > 0 || h > 0 || min > 0)) {
            const matCost = (material.pricePerKg / 1000) * g;
            setMaterialCost(matCost);
            
            const totalHours = h + (min / 60);
            const elecCost = (watts / 1000) * totalHours * kw;
            setElectricityCost(elecCost);
            
            const total = matCost + elecCost;
            setTotalCost(total);
            setSuggestedPrice(total * (1 + (margin / 100)));
        } else {
            setMaterialCost(0);
            setElectricityCost(0);
            setTotalCost(0);
            setSuggestedPrice(0);
        }
    }, [calcGrams, calcHours, calcMinutes, calcMaterialId, kwPrice, printerPowerW, profitMargin, materials]);

    const handleSaveOrder = () => {
        if (!calcGrams) return;
        const newOrder: Order = {
            id: Date.now().toString(),
            client: 'New Client',
            item: 'New Print',
            grams: Number(calcGrams) || 0,
            materialId: calcMaterialId,
            price: suggestedPrice,
            cost: totalCost,
            status: 'pending',
            date: new Date().toISOString().split('T')[0]
        };
        setOrders([...orders, newOrder]);
        setActiveTab('orders');
    };

    return (
        <div className="max-w-6xl mx-auto space-y-6 animate-fade-in pb-20">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold bg-gradient-to-r from-primary to-purple-400 bg-clip-text text-transparent">
                        Control de Producción
                    </h1>
                    <p className="text-gray-400 mt-1">Gestiona tu granja 3D, calcula costos y organiza tus pedidos.</p>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex space-x-2 border-b border-white/10 pb-2">
                <button 
                    onClick={() => setActiveTab('calculator')}
                    className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-all ${activeTab === 'calculator' ? 'bg-primary/20 text-primary font-medium' : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'}`}
                >
                    <Calculator size={18} />
                    <span>Calculadora</span>
                </button>
                <button 
                    onClick={() => setActiveTab('materials')}
                    className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-all ${activeTab === 'materials' ? 'bg-primary/20 text-primary font-medium' : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'}`}
                >
                    <Package size={18} />
                    <span>Materiales y Stock</span>
                </button>
                <button 
                    onClick={() => setActiveTab('orders')}
                    className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-all ${activeTab === 'orders' ? 'bg-primary/20 text-primary font-medium' : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'}`}
                >
                    <ClipboardList size={18} />
                    <span>Pedidos</span>
                    <span className="bg-primary text-white text-xs px-2 py-0.5 rounded-full ml-2">{orders.filter(o => o.status === 'pending').length}</span>
                </button>
            </div>

            {/* Content */}
            <div className="mt-6">
                {activeTab === 'calculator' && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                        {/* Inputs */}
                        <div className="glass p-6 rounded-2xl border border-white/10 space-y-6 relative overflow-hidden">
                            <div className="absolute top-0 right-0 p-4 opacity-10">
                                <Calculator size={100} />
                            </div>
                            <h2 className="text-xl font-bold flex items-center space-x-2">
                                <Settings className="text-primary" size={20} />
                                <span>Parámetros de Impresión</span>
                            </h2>
                            
                            {/* Image Upload Area */}
                            <div className="bg-primary/10 border border-primary/20 p-4 rounded-xl relative hover:bg-primary/20 transition-all group overflow-hidden">
                                {!uploadedImage && (
                                    <input 
                                        type="file" 
                                        accept="image/*" 
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                                        onChange={handleImageUpload} 
                                    />
                                )}
                                {uploadedImage ? (
                                    <div className="flex items-center space-x-4 relative">
                                        <img src={uploadedImage} alt="Orca Screenshot" className="w-16 h-16 object-cover rounded-lg border border-primary/50" />
                                        <div>
                                            <h3 className="font-medium text-white">Captura Cargada</h3>
                                            <p className={`text-sm font-medium ${ocrStatus.includes('Error') || ocrStatus.includes('No clear') || ocrStatus.includes('manualmente') ? 'text-yellow-400' : 'text-green-400'}`}>{ocrStatus === 'Analyzing image with AI...' ? 'Analizando imagen con IA...' : ocrStatus === 'Data extracted successfully!' ? '¡Datos extraídos con éxito!' : ocrStatus === 'No clear values found. Please enter manually.' ? 'No se encontraron valores. Ingresar manualmente.' : ocrStatus === 'Error scanning image.' ? 'Error al leer la imagen.' : ocrStatus}</p>
                                        </div>
                                        <button 
                                            className="absolute top-0 right-0 p-1 text-gray-400 hover:text-red-400 bg-black/50 rounded-full z-20" 
                                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setUploadedImage(null); setOcrStatus(''); }}
                                        >
                                            <X size={16}/>
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center space-x-3">
                                            <div className="bg-primary/20 p-2 rounded-lg group-hover:bg-primary/30">
                                                <Upload className="text-primary" size={20} />
                                            </div>
                                            <div>
                                                <h3 className="font-medium text-white">Extraer de Orca Slicer</h3>
                                                <p className="text-sm text-gray-400">Click para subir captura de pantalla</p>
                                            </div>
                                        </div>
                                        <ImageIcon className="text-gray-500 group-hover:text-primary transition-colors" />
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <label className="text-sm text-gray-400">Peso (Gramos)</label>
                                    <input 
                                        type="number" 
                                        value={calcGrams}
                                        onChange={(e) => setCalcGrams(e.target.value)}
                                        className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                        placeholder="ej. 150"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm text-gray-400">Material</label>
                                    <select 
                                        value={calcMaterialId}
                                        onChange={(e) => setCalcMaterialId(e.target.value)}
                                        className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                    >
                                        {materials.map(m => (
                                            <option key={m.id} value={m.id}>{m.name} - ${m.pricePerKg.toLocaleString()}/kg</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <label className="text-sm text-gray-400">Tiempo (Horas)</label>
                                    <input 
                                        type="number" 
                                        value={calcHours}
                                        onChange={(e) => setCalcHours(e.target.value)}
                                        className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                        placeholder="Horas"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm text-gray-400">Tiempo (Minutos)</label>
                                    <input 
                                        type="number" 
                                        value={calcMinutes}
                                        onChange={(e) => setCalcMinutes(e.target.value)}
                                        className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                        placeholder="Minutos"
                                    />
                                </div>
                            </div>

                            <div className="pt-4 border-t border-white/10 space-y-4">
                                <h3 className="text-sm font-medium text-gray-300">Configuración Avanzada</h3>
                                <div className="grid grid-cols-3 gap-4">
                                    <div className="space-y-1">
                                        <label className="text-xs text-gray-500">Precio kW/h ($)</label>
                                        <input type="number" value={kwPrice} onChange={e => setKwPrice(e.target.value)} className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-primary text-white" />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-xs text-gray-500">Consumo (Watts)</label>
                                        <input type="number" value={printerPowerW} onChange={e => setPrinterPowerW(e.target.value)} className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-primary text-white" />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-xs text-gray-500">Ganancia (%)</label>
                                        <input type="number" value={profitMargin} onChange={e => setProfitMargin(e.target.value)} className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-primary text-white" />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Results */}
                        <div className="glass p-6 rounded-2xl border border-white/10 space-y-6 flex flex-col justify-between">
                            <div>
                                <h2 className="text-xl font-bold mb-6">Desglose de Costos</h2>
                                
                                <div className="space-y-4">
                                    <div className="flex justify-between items-center p-3 rounded-lg bg-white/5">
                                        <span className="text-gray-400">Costo de Material</span>
                                        <span className="font-mono text-lg">${materialCost.toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center p-3 rounded-lg bg-white/5">
                                        <span className="text-gray-400">Costo de Electricidad</span>
                                        <span className="font-mono text-lg">${electricityCost.toFixed(2)}</span>
                                    </div>
                                    <div className="flex justify-between items-center p-3 rounded-lg bg-white/5 border border-white/10">
                                        <span className="text-gray-300 font-medium">Costo Neto Total</span>
                                        <span className="font-mono text-xl text-yellow-400 font-bold">${totalCost.toFixed(2)}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-gradient-to-br from-primary/20 to-purple-500/20 p-6 rounded-xl border border-primary/30 relative overflow-hidden group">
                                <div className="absolute inset-0 bg-primary/10 group-hover:bg-primary/20 transition-colors"></div>
                                <div className="relative z-10 flex flex-col items-center justify-center text-center space-y-2">
                                    <span className="text-sm font-medium text-primary uppercase tracking-wider">Precio Sugerido</span>
                                    <span className="text-5xl font-bold text-white tracking-tight">${suggestedPrice.toFixed(0)}</span>
                                    <span className="text-xs text-gray-400 pt-2">Incluye {profitMargin}% de ganancia</span>
                                </div>
                            </div>

                            <button 
                                onClick={handleSaveOrder}
                                disabled={totalCost === 0}
                                className="w-full py-4 rounded-xl font-bold bg-primary hover:bg-primary/90 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2 shadow-lg shadow-primary/20"
                            >
                                <ClipboardList size={20} />
                                <span>Agendar Pedido con este Cálculo</span>
                            </button>
                        </div>
                    </div>
                )}

                {activeTab === 'materials' && (
                    <div className="glass rounded-2xl border border-white/10 overflow-hidden">
                        <div className="p-6 border-b border-white/10 flex justify-between items-center">
                            <h2 className="text-xl font-bold">Inventario de Materiales</h2>
                            <button className="flex items-center space-x-2 bg-white/10 hover:bg-white/20 px-4 py-2 rounded-lg transition-colors">
                                <Plus size={18} />
                                <span>Agregar Material</span>
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-white/5 border-b border-white/10">
                                    <tr>
                                        <th className="p-4 text-sm font-medium text-gray-400">Material</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Tipo</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Color</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Precio/kg</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Stock (kg)</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {materials.map(mat => (
                                        <tr key={mat.id} className="hover:bg-white/5 transition-colors">
                                            <td className="p-4 font-medium">{mat.name}</td>
                                            <td className="p-4"><span className="bg-primary/20 text-primary text-xs px-2 py-1 rounded-full">{mat.type}</span></td>
                                            <td className="p-4 flex items-center space-x-2">
                                                <div className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: mat.color.toLowerCase() === 'white' ? '#fff' : mat.color.toLowerCase() === 'black' ? '#000' : mat.color }}></div>
                                                <span>{mat.color}</span>
                                            </td>
                                            <td className="p-4 font-mono">${mat.pricePerKg.toLocaleString()}</td>
                                            <td className="p-4">
                                                <span className={`${mat.stockKg < 1 ? 'text-red-400 font-bold' : 'text-green-400'}`}>{mat.stockKg} kg</span>
                                            </td>
                                            <td className="p-4">
                                                <button className="text-gray-500 hover:text-red-400 transition-colors">
                                                    <Trash2 size={18} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {activeTab === 'orders' && (
                    <div className="glass rounded-2xl border border-white/10 overflow-hidden">
                        <div className="p-6 border-b border-white/10 flex justify-between items-center">
                            <h2 className="text-xl font-bold">Pedidos Pendientes</h2>
                            <button 
                                onClick={() => setShowNewOrderForm(!showNewOrderForm)}
                                className="flex items-center space-x-2 bg-primary/20 text-primary hover:bg-primary/30 px-4 py-2 rounded-lg transition-colors"
                            >
                                {showNewOrderForm ? <X size={18} /> : <Plus size={18} />}
                                <span>{showNewOrderForm ? 'Ocultar' : 'Nuevo Pedido'}</span>
                            </button>
                        </div>
                        
                        {/* New Order Form */}
                        {showNewOrderForm && (
                            <div className="p-6 bg-white/5 border-b border-white/10 animate-fade-in">
                                <h3 className="text-lg font-medium text-white mb-4">Agendar Nuevo Pedido</h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-sm text-gray-400">Nombre del Cliente</label>
                                        <input 
                                            type="text" 
                                            value={manualOrder.client}
                                            onChange={e => setManualOrder({...manualOrder, client: e.target.value})}
                                            className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                            placeholder="ej. Juan Pérez"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm text-gray-400">Pieza / Pedido</label>
                                        <input 
                                            type="text" 
                                            value={manualOrder.item}
                                            onChange={e => setManualOrder({...manualOrder, item: e.target.value})}
                                            className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                            placeholder="ej. Goku 20cm"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm text-gray-400">Peso (Gramos)</label>
                                        <input 
                                            type="number" 
                                            value={manualOrder.grams || ''}
                                            onChange={e => setManualOrder({...manualOrder, grams: Number(e.target.value)})}
                                            className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                            placeholder="Gramos"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-sm text-gray-400">Precio Acordado ($)</label>
                                        <input 
                                            type="number" 
                                            value={manualOrder.price || ''}
                                            onChange={e => setManualOrder({...manualOrder, price: Number(e.target.value)})}
                                            className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 focus:outline-none focus:border-primary text-white"
                                            placeholder="Precio Final"
                                        />
                                    </div>
                                </div>
                                <div className="mt-4 flex justify-end">
                                    <button 
                                        onClick={handleManualOrderSave}
                                        disabled={!manualOrder.client || !manualOrder.item}
                                        className="bg-primary hover:bg-primary/90 text-white px-6 py-2 rounded-lg font-medium transition-colors disabled:opacity-50"
                                    >
                                        Guardar Pedido
                                    </button>
                                </div>
                            </div>
                        )}
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-white/5 border-b border-white/10">
                                    <tr>
                                        <th className="p-4 text-sm font-medium text-gray-400">Fecha</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Cliente / Pedido</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Peso</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Costo / Precio</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Estado</th>
                                        <th className="p-4 text-sm font-medium text-gray-400">Acciones</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {orders.map(order => (
                                        <tr key={order.id} className="hover:bg-white/5 transition-colors">
                                            <td className="p-4 text-sm text-gray-400">{order.date}</td>
                                            <td className="p-4">
                                                <div className="font-medium text-white">{order.client}</div>
                                                <div className="text-sm text-gray-400">{order.item}</div>
                                            </td>
                                            <td className="p-4">{order.grams}g</td>
                                            <td className="p-4">
                                                <div className="text-sm text-gray-400 border-b border-white/10 inline-block pb-0.5 mb-0.5">Cost: ${order.cost.toFixed(0)}</div>
                                                <div className="font-medium text-green-400">Sell: ${order.price.toFixed(0)}</div>
                                            </td>
                                            <td className="p-4">
                                                <select 
                                                    className={`bg-black/50 border border-white/10 rounded-lg px-3 py-1 text-sm focus:outline-none ${order.status === 'completed' ? 'text-green-400' : order.status === 'printing' ? 'text-blue-400' : 'text-yellow-400'}`}
                                                    value={order.status}
                                                    onChange={(e) => {
                                                        const newOrders = [...orders];
                                                        const idx = newOrders.findIndex(o => o.id === order.id);
                                                        if (idx !== -1) newOrders[idx].status = e.target.value as any;
                                                        setOrders(newOrders);
                                                    }}
                                                >
                                                    <option value="pending" className="text-yellow-400">Pendiente</option>
                                                    <option value="printing" className="text-blue-400">Imprimiendo</option>
                                                    <option value="completed" className="text-green-400">Completado</option>
                                                    <option value="delivered" className="text-gray-400">Entregado</option>
                                                </select>
                                            </td>
                                            <td className="p-4">
                                                <button className="text-gray-500 hover:text-red-400 transition-colors">
                                                    <Trash2 size={18} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {orders.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="p-8 text-center text-gray-500">
                                                No hay pedidos pendientes
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
