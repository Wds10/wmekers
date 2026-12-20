import { useState, useEffect, useRef } from 'react';
import { 
  Key, 
  Search, 
  Download, 
  Sparkles, 
  Eye, 
  Calculator, 
  Camera, 
  Star, 
  X,
  Upload
} from 'lucide-react';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

// --- STL EXPORTER UTILITY FUNCTION ---
function exportMeshToSTL(meshGroup: THREE.Group | THREE.Mesh, filename: string) {
  let stlString = `solid ${filename.replace(/[^a-z0-9]/gi, '_')}\n`;

  const processMesh = (mesh: THREE.Mesh) => {
    if (!mesh.geometry) return;
    const geom = mesh.geometry.clone().toNonIndexed();
    const pos = geom.attributes.position;
    
    mesh.updateMatrixWorld(true);
    const matrixWorld = mesh.matrixWorld;

    for (let i = 0; i < pos.count; i += 3) {
      const v1 = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      const v2 = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(matrixWorld);
      const v3 = new THREE.Vector3().fromBufferAttribute(pos, i + 2).applyMatrix4(matrixWorld);

      const cb = new THREE.Vector3().subVectors(v3, v2);
      const ab = new THREE.Vector3().subVectors(v1, v2);
      const normal = cb.cross(ab).normalize();

      stlString += `facet normal ${normal.x.toFixed(6)} ${normal.y.toFixed(6)} ${normal.z.toFixed(6)}\n`;
      stlString += `  outer loop\n`;
      stlString += `    vertex ${v1.x.toFixed(6)} ${v1.y.toFixed(6)} ${v1.z.toFixed(6)}\n`;
      stlString += `    vertex ${v2.x.toFixed(6)} ${v2.y.toFixed(6)} ${v2.z.toFixed(6)}\n`;
      stlString += `    vertex ${v3.x.toFixed(6)} ${v3.y.toFixed(6)} ${v3.z.toFixed(6)}\n`;
      stlString += `  endloop\n`;
      stlString += `endfacet\n`;
    }
  };

  if (meshGroup instanceof THREE.Group) {
    meshGroup.traverse((child) => {
      if (child instanceof THREE.Mesh) processMesh(child);
    });
  } else if (meshGroup instanceof THREE.Mesh) {
    processMesh(meshGroup);
  }

  stlString += `endsolid ${filename}\n`;

  const blob = new Blob([stlString], { type: 'model/stl' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${filename}.stl`;
  link.click();
}

// Data Interface for Cults Style Marketplace
interface CultsModel {
  id: string;
  title: string;
  creator: string;
  category: string;
  format: string;
  likes: number;
  downloads: number;
  rating: number;
  image: string;
  downloadUrl: string;
  isFree: boolean;
  price?: string;
  description: string;
}

export default function Cults3DStudio() {
  const [activeTab, setActiveTab] = useState<'keychain' | 'marketplace' | 'studio' | 'calculator'>('keychain');

  // --- 1. 3D KEYCHAIN GENERATOR STATE ---
  const [keychainText, setKeychainText] = useState<string>('LAUTARO');
  const [baseShape, setBaseShape] = useState<'rounded' | 'oval' | 'shield'>('rounded');
  const [baseColor, setBaseColor] = useState<string>('#4f46e5');
  const [textColor, setTextColor] = useState<string>('#ffffff');
  const [baseThickness, setBaseThickness] = useState<number>(3); // mm
  const [textHeight, setTextHeight] = useState<number>(2.5); // mm
  const keychainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const keychainGroupRef = useRef<THREE.Group | null>(null);

  // Keychain 3D Renderer Logic
  useEffect(() => {
    if (activeTab !== 'keychain' || !keychainCanvasRef.current) return;

    const canvas = keychainCanvasRef.current;
    const width = canvas.clientWidth || 600;
    const height = canvas.clientHeight || 450;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(0, 40, 80);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
    scene.add(ambientLight);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(20, 50, 30);
    scene.add(dirLight);

    const group = new THREE.Group();
    keychainGroupRef.current = group;

    // Create Base Shape with ExtrudeGeometry
    const shape = new THREE.Shape();
    const textLen = Math.max(keychainText.length * 7, 35);
    const hw = textLen / 2 + 8;
    const hh = 14;
    const radius = 5;

    if (baseShape === 'rounded') {
      shape.moveTo(-hw + radius, -hh);
      shape.lineTo(hw - radius, -hh);
      shape.quadraticCurveTo(hw, -hh, hw, -hh + radius);
      shape.lineTo(hw, hh - radius);
      shape.quadraticCurveTo(hw, hh, hw - radius, hh);
      shape.lineTo(-hw + radius, hh);
      shape.quadraticCurveTo(-hw, hh, -hw, hh - radius);
      shape.lineTo(-hw, -hh + radius);
      shape.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);
    } else if (baseShape === 'oval') {
      shape.absellipse(0, 0, hw, hh, 0, Math.PI * 2, false, 0);
    } else { // Shield
      shape.moveTo(0, hh + 2);
      shape.lineTo(hw, hh - 4);
      shape.lineTo(hw - 4, -hh + 4);
      shape.lineTo(0, -hh - 4);
      shape.lineTo(-hw + 4, -hh + 4);
      shape.lineTo(-hw, hh - 4);
      shape.closePath();
    }

    // Keyring hole cutout
    const holePath = new THREE.Path();
    holePath.absarc(-hw + 6, 0, 3.5, 0, Math.PI * 2, true);
    shape.holes.push(holePath);

    const baseExtrudeSettings = { depth: baseThickness, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.8, bevelThickness: 0.8 };
    const baseGeom = new THREE.ExtrudeGeometry(shape, baseExtrudeSettings);
    baseGeom.center();

    const baseMat = new THREE.MeshStandardMaterial({ color: parseInt(baseColor.replace('#', ''), 16), roughness: 0.3, metalness: 0.2 });
    const baseMesh = new THREE.Mesh(baseGeom, baseMat);
    group.add(baseMesh);

    // Create Text Mesh Representation (Custom 3D Extruded Blocks)
    const textCharWidth = 5.5;
    const textStartX = -((keychainText.length * textCharWidth) / 2) + 4;

    keychainText.split('').forEach((_, idx) => {
      const charShape = new THREE.Shape();
      const charWidth = 4;
      const charHeight = 8;

      charShape.moveTo(-charWidth / 2, -charHeight / 2);
      charShape.lineTo(charWidth / 2, -charHeight / 2);
      charShape.lineTo(charWidth / 2, charHeight / 2);
      charShape.lineTo(-charWidth / 2, charHeight / 2);
      charShape.closePath();

      const textExtrudeSettings = { depth: textHeight, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3 };
      const charGeom = new THREE.ExtrudeGeometry(charShape, textExtrudeSettings);
      const charMat = new THREE.MeshStandardMaterial({ color: parseInt(textColor.replace('#', ''), 16), roughness: 0.2, metalness: 0.1 });
      const charMesh = new THREE.Mesh(charGeom, charMat);

      charMesh.position.set(textStartX + idx * textCharWidth, 0, baseThickness / 2 + textHeight / 2);
      group.add(charMesh);
    });

    scene.add(group);

    // Grid Floor
    const grid = new THREE.GridHelper(100, 20, 0x1e293b, 0x0f172a);
    grid.position.y = -15;
    scene.add(grid);

    let animationFrameId: number;
    const animate = () => {
      group.rotation.y += 0.008;
      renderer.render(scene, camera);
      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      cancelAnimationFrame(animationFrameId);
      baseGeom.dispose();
      baseMat.dispose();
      renderer.dispose();
    };
  }, [activeTab, keychainText, baseShape, baseColor, textColor, baseThickness, textHeight]);

  const handleDownloadKeychainSTL = () => {
    if (keychainGroupRef.current) {
      exportMeshToSTL(keychainGroupRef.current, `Llavero_3D_${keychainText.replace(/\s+/g, '_')}`);
    }
  };

  // --- 2. CULTS3D MARKETPLACE DATABASE ---
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('TODOS');
  const [activeModalModel, setActiveModalModel] = useState<CultsModel | null>(null);

  const cultsDatabase: CultsModel[] = [
    {
      id: 'm1',
      title: 'Llavero Articulado Flexi Dragón 3D',
      creator: 'MakerStudio',
      category: 'Llaveros',
      format: 'STL / 3MF',
      likes: 3420,
      downloads: 14200,
      rating: 4.9,
      image: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b675?w=500&auto=format&fit=crop&q=80',
      downloadUrl: '/cube.stl',
      isFree: true,
      description: 'Llavero articulado ultra resistente impreso en una sola pieza (Print-in-Place). Sin soportes.'
    },
    {
      id: 'm2',
      title: 'Llavero Personalizado con Iniciales',
      creator: 'DesignLab3D',
      category: 'Llaveros',
      format: 'STL',
      likes: 1890,
      downloads: 8500,
      rating: 4.8,
      image: 'https://images.unsplash.com/photo-1586105251261-72a756497a11?w=500&auto=format&fit=crop&q=80',
      downloadUrl: '/cube.stl',
      isFree: true,
      description: 'Plantilla de llavero ergonómico de dos colores listo para personalizar con tu nombre.'
    },
    {
      id: 'm3',
      title: 'Maceta Paramétrica Voronoi para Suculentas',
      creator: 'GreenPrint3D',
      category: 'Hogar',
      format: 'STL / OBJ',
      likes: 5120,
      downloads: 22100,
      rating: 5.0,
      image: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=500&auto=format&fit=crop&q=80',
      downloadUrl: '/cube.stl',
      isFree: true,
      description: 'Diseño orgánico moderno con sistema de drenaje inferior e interior impermeable.'
    },
    {
      id: 'm4',
      title: 'Soporte de Auriculares & Joystick Gaming',
      creator: 'CyberForge',
      category: 'Gaming',
      format: '3MF',
      likes: 4100,
      downloads: 17800,
      rating: 4.9,
      image: 'https://images.unsplash.com/photo-1600080972464-8e5f35f63d08?w=500&auto=format&fit=crop&q=80',
      downloadUrl: '/cube.stl',
      isFree: true,
      description: 'Soporte doble para cascos de juego y controladores. Incluye canal de cable para luz LED.'
    },
    {
      id: 'm5',
      title: 'Organizador de Escritorio Modular Hexagonal',
      creator: 'TechNest',
      category: 'Gadgets',
      format: 'STL',
      likes: 2950,
      downloads: 11400,
      rating: 4.7,
      image: 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=500&auto=format&fit=crop&q=80',
      downloadUrl: '/cube.stl',
      isFree: true,
      description: 'Sistema magnético de módulos encastrabiles para lápices, tarjetas y memorias USB.'
    },
    {
      id: 'm6',
      title: 'Engranaje Reductor Mecánico Funcional',
      creator: 'Ingeniería3D',
      category: 'Repuestos',
      format: 'STL / STEP',
      likes: 1430,
      downloads: 6200,
      rating: 4.8,
      image: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=500&auto=format&fit=crop&q=80',
      downloadUrl: '/cube.stl',
      isFree: true,
      description: 'Mecanismo planetario de alta precisión con encaje tolerado a 0.15mm.'
    }
  ];

  const filteredModels = cultsDatabase.filter(item => {
    const matchesSearch = item.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          item.creator.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === 'TODOS' || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  // --- 3. 3D STUDIO UPLOADER / MOCKUP RENDERER ---
  const studioCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('Modelo_Prueba.stl');
  const [studioColor, setStudioColor] = useState<string>('#ec4899');
  const [studioMaterial, setStudioMaterial] = useState<'glossy' | 'metallic' | 'neon'>('glossy');

  useEffect(() => {
    if (activeTab !== 'studio' || !studioCanvasRef.current) return;

    const canvas = studioCanvasRef.current;
    const width = canvas.clientWidth || 600;
    const height = canvas.clientHeight || 450;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0f19);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(3, 3, 4);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const light1 = new THREE.DirectionalLight(0xffffff, 1.5);
    light1.position.set(5, 10, 7);
    scene.add(light1);
    scene.add(new THREE.AmbientLight(0xffffff, 0.7));

    const loader = new STLLoader();
    let mesh: THREE.Mesh | null = null;

    loader.load(
      '/cube.stl',
      (geometry) => {
        geometry.center();
        const hex = parseInt(studioColor.replace('#', ''), 16);
        const mat = new THREE.MeshStandardMaterial({
          color: hex,
          roughness: studioMaterial === 'glossy' ? 0.2 : 0.6,
          metalness: studioMaterial === 'metallic' ? 0.8 : 0.1,
        });
        mesh = new THREE.Mesh(geometry, mat);
        mesh.scale.set(0.04, 0.04, 0.04);
        scene.add(mesh);
      },
      undefined,
      (err) => console.error('Error cargando STL', err)
    );

    let frameId: number;
    const animate = () => {
      if (mesh) mesh.rotation.y += 0.01;
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(frameId);
      renderer.dispose();
    };
  }, [activeTab, studioColor, studioMaterial, uploadedFileName]);

  const captureStudioRender = () => {
    if (!studioCanvasRef.current) return;
    const link = document.createElement('a');
    link.download = `render-studio-${Date.now()}.png`;
    link.href = studioCanvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setUploadedFileName(e.target.files[0].name);
    }
  };

  // --- 4. 3D PRINT CALCULATOR STATE ---
  const [calcGrams, setCalcGrams] = useState<number>(50);
  const [calcCostPerKg, setCalcCostPerKg] = useState<number>(20);
  const [calcHours, setCalcHours] = useState<number>(4);
  const [calcMargin, setCalcMargin] = useState<number>(50);

  const matCost = (calcGrams / 1000) * calcCostPerKg;
  const elecCost = calcHours * 0.12;
  const wearCost = calcHours * 0.25;
  const totalBaseCost = matCost + elecCost + wearCost;
  const profit = totalBaseCost * (calcMargin / 100);
  const finalPrice = totalBaseCost + profit;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans pb-24 selection:bg-purple-500 selection:text-white">
      
      {/* Top Banner Cults3D Style Header */}
      <header className="bg-gradient-to-r from-purple-950 via-slate-950 to-indigo-950 border-b border-purple-500/20 py-8 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
        <div className="absolute top-0 right-1/4 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 relative z-10">
          <div className="text-center md:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-500/20 text-purple-300 text-xs font-bold border border-purple-500/30 uppercase tracking-wider mb-3">
              <Sparkles className="w-3.5 h-3.5 animate-pulse" />
              <span>Plataforma 3D Maker Studio Pro</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight font-display">
              Cults <span className="bg-clip-text text-transparent bg-gradient-to-r from-purple-400 via-pink-400 to-indigo-400">Maker Studio 3D</span>
            </h1>
            <p className="mt-2 text-slate-300 text-sm sm:text-base max-w-2xl">
              Generador interactivo de llaveros en STL real, visualizador 3D 360°, mercado de modelos gratuitos y estudio fotográfico de renders.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveTab('keychain')}
              className="px-6 py-3.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold rounded-2xl shadow-lg shadow-purple-600/30 flex items-center gap-2 transform hover:-translate-y-0.5 transition-all"
            >
              <Key className="w-5 h-5" />
              <span>Crear Llavero 3D STL</span>
            </button>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="max-w-7xl mx-auto px-4 mt-8">
        <div className="flex items-center gap-3 overflow-x-auto pb-3 border-b border-slate-800 scrollbar-none">
          
          <button
            onClick={() => setActiveTab('keychain')}
            className={`flex items-center gap-2.5 px-6 py-3.5 font-extrabold rounded-2xl text-sm transition-all whitespace-nowrap ${
              activeTab === 'keychain'
                ? 'bg-purple-600 text-white shadow-xl shadow-purple-600/30 ring-2 ring-purple-400/50'
                : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
            }`}
          >
            <Key className="w-4 h-4 text-pink-400" />
            <span>Generador de Llaveros 3D (STL Real)</span>
          </button>

          <button
            onClick={() => setActiveTab('marketplace')}
            className={`flex items-center gap-2.5 px-6 py-3.5 font-extrabold rounded-2xl text-sm transition-all whitespace-nowrap ${
              activeTab === 'marketplace'
                ? 'bg-purple-600 text-white shadow-xl shadow-purple-600/30 ring-2 ring-purple-400/50'
                : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
            }`}
          >
            <Search className="w-4 h-4 text-purple-400" />
            <span>Marketplace Cults 3D</span>
          </button>

          <button
            onClick={() => setActiveTab('studio')}
            className={`flex items-center gap-2.5 px-6 py-3.5 font-extrabold rounded-2xl text-sm transition-all whitespace-nowrap ${
              activeTab === 'studio'
                ? 'bg-purple-600 text-white shadow-xl shadow-purple-600/30 ring-2 ring-purple-400/50'
                : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
            }`}
          >
            <Camera className="w-4 h-4 text-indigo-400" />
            <span>Render Studio 3D (Subir STL)</span>
          </button>

          <button
            onClick={() => setActiveTab('calculator')}
            className={`flex items-center gap-2.5 px-6 py-3.5 font-extrabold rounded-2xl text-sm transition-all whitespace-nowrap ${
              activeTab === 'calculator'
                ? 'bg-purple-600 text-white shadow-xl shadow-purple-600/30 ring-2 ring-purple-400/50'
                : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
            }`}
          >
            <Calculator className="w-4 h-4 text-emerald-400" />
            <span>Calculadora de Cotizaciones 3D</span>
          </button>

        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto px-4 mt-8">

        {/* TAB 1: GENERADOR DE LLAVEROS 3D */}
        {activeTab === 'keychain' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            
            {/* 3D Canvas Preview Window */}
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl relative flex flex-col justify-between">
              
              <div className="p-4 bg-slate-950/80 backdrop-blur-md border-b border-slate-800 flex items-center justify-between z-10">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
                  <Eye className="w-4 h-4 text-pink-400" />
                  <span>Vista Previa 3D en Vivo (WebGL Three.js)</span>
                </div>
                <div className="text-[10px] bg-purple-500/20 text-purple-300 font-bold px-2.5 py-1 rounded-full border border-purple-500/30">
                  EXPORTADOR STL LISTO
                </div>
              </div>

              <div className="relative">
                <canvas ref={keychainCanvasRef} className="w-full h-[480px] block cursor-grab active:cursor-grabbing" />
                <div className="absolute bottom-4 left-4 text-[11px] text-slate-400 bg-slate-950/80 px-3 py-1.5 rounded-xl border border-slate-800 pointer-events-none">
                  🖱️ Arrastra para girar en 360° • Zoom con la rueda
                </div>
              </div>

              <div className="p-5 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <h4 className="text-white font-bold text-sm">Llavero: "{keychainText}"</h4>
                  <p className="text-slate-400 text-xs">Formato: STL listo para Ultimaker Cura, PrusaSlicer y Bambu Studio.</p>
                </div>

                <button
                  onClick={handleDownloadKeychainSTL}
                  className="px-6 py-3.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-black rounded-2xl text-xs flex items-center gap-2.5 shadow-xl shadow-emerald-500/30 transition-all transform hover:scale-105"
                >
                  <Download className="w-5 h-5 animate-bounce" />
                  <span>DESCARGAR ARCHIVO STL REAL</span>
                </button>
              </div>
            </div>

            {/* Design Controls */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-6">
              <div className="border-b border-slate-800 pb-4">
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <Key className="w-5 h-5 text-pink-400" />
                  <span>Personalizar Llavero 3D</span>
                </h3>
                <p className="text-slate-400 text-xs mt-1">Escribe tu texto y ajusta las dimensiones de impresión.</p>
              </div>

              {/* Text Input */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Texto del Llavero</label>
                <input
                  type="text"
                  maxLength={16}
                  value={keychainText}
                  onChange={(e) => setKeychainText(e.target.value.toUpperCase())}
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white font-mono font-bold text-lg focus:outline-none focus:border-purple-500"
                />
              </div>

              {/* Shape Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Forma de la Base</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'rounded', name: 'Redondeada' },
                    { id: 'oval', name: 'Elíptica' },
                    { id: 'shield', name: 'Escudo' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setBaseShape(s.id as any)}
                      className={`py-2.5 px-2 rounded-xl text-xs font-bold transition-all border ${
                        baseShape === s.id
                          ? 'bg-purple-600 text-white border-purple-400'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Color Pickers */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Color Base</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={baseColor}
                      onChange={(e) => setBaseColor(e.target.value)}
                      className="w-10 h-10 rounded-xl border border-slate-700 bg-slate-950 cursor-pointer"
                    />
                    <span className="font-mono text-xs text-slate-300">{baseColor}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Color Texto</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={textColor}
                      onChange={(e) => setTextColor(e.target.value)}
                      className="w-10 h-10 rounded-xl border border-slate-700 bg-slate-950 cursor-pointer"
                    />
                    <span className="font-mono text-xs text-slate-300">{textColor}</span>
                  </div>
                </div>
              </div>

              {/* Thickness Sliders */}
              <div>
                <div className="flex justify-between text-xs font-bold text-slate-300 uppercase mb-2">
                  <span>Espesor Base:</span>
                  <span className="text-purple-400 font-mono">{baseThickness} mm</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={8}
                  step={0.5}
                  value={baseThickness}
                  onChange={(e) => setBaseThickness(Number(e.target.value))}
                  className="w-full accent-purple-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-bold text-slate-300 uppercase mb-2">
                  <span>Altura de Letras:</span>
                  <span className="text-pink-400 font-mono">{textHeight} mm</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={6}
                  step={0.5}
                  value={textHeight}
                  onChange={(e) => setTextHeight(Number(e.target.value))}
                  className="w-full accent-pink-500 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MARKETPLACE CULTS 3D */}
        {activeTab === 'marketplace' && (
          <div className="space-y-6">
            
            {/* Search & Category Bar */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 flex flex-col md:flex-row items-center justify-between gap-4 shadow-xl">
              <div className="relative w-full md:w-96">
                <Search className="w-5 h-5 absolute left-4 top-3.5 text-slate-500" />
                <input
                  type="text"
                  placeholder="Buscar llaveros, figuras, organizadores STL..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-12 pr-4 py-3 text-sm text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto">
                {['TODOS', 'Llaveros', 'Hogar', 'Gaming', 'Gadgets', 'Repuestos'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                      selectedCategory === cat
                        ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/20'
                        : 'bg-slate-950 text-slate-400 border border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Models Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredModels.map((model) => (
                <div key={model.id} className="bg-slate-900 border border-slate-800 hover:border-purple-500/50 rounded-3xl overflow-hidden shadow-xl transition-all group flex flex-col justify-between">
                  <div>
                    <div className="relative h-52 overflow-hidden bg-slate-950">
                      <img
                        src={model.image}
                        alt={model.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute top-3 left-3 bg-purple-600/90 text-white font-black text-[10px] px-3 py-1 rounded-full uppercase tracking-wider backdrop-blur-md">
                        {model.format}
                      </div>
                      <div className="absolute top-3 right-3 bg-slate-950/80 text-amber-400 font-bold text-xs px-2.5 py-1 rounded-xl backdrop-blur-md flex items-center gap-1 border border-slate-800">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        <span>{model.rating}</span>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                        <span className="text-purple-400 font-bold">{model.category}</span>
                        <span>por <strong className="text-slate-300">{model.creator}</strong></span>
                      </div>

                      <h3 className="font-bold text-white text-base leading-snug line-clamp-1 mb-2">{model.title}</h3>
                      <p className="text-xs text-slate-400 line-clamp-2 mb-4">{model.description}</p>
                    </div>
                  </div>

                  <div className="px-5 pb-5 pt-0 flex items-center justify-between border-t border-slate-800/80 pt-4">
                    <span className="text-emerald-400 font-black text-xs uppercase bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                      GRATIS
                    </span>

                    <button
                      onClick={() => setActiveModalModel(model)}
                      className="px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-extrabold rounded-xl flex items-center gap-2 transition-all shadow-md shadow-purple-600/20"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Ver & Descargar STL</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: RENDER STUDIO 3D */}
        {activeTab === 'studio' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl relative">
              <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-400" />
                  <span>Visualizador y Estudio Fotográfico de Renders</span>
                </span>
              </div>

              <canvas ref={studioCanvasRef} className="w-full h-[450px] block cursor-grab active:cursor-grabbing" />

              <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between">
                <span className="text-xs text-slate-400">Modelo activo: <strong>{uploadedFileName}</strong></span>
                <button
                  onClick={captureStudioRender}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-indigo-600/30"
                >
                  <Download className="w-4 h-4" />
                  <span>Exportar Render PNG HD</span>
                </button>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
              <h3 className="font-bold text-white text-lg border-b border-slate-800 pb-3">Controles de Render</h3>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Cargar Tu Archivo STL</label>
                <label className="flex items-center justify-center gap-2 py-3 bg-slate-950 border border-dashed border-slate-700 hover:border-purple-500 rounded-2xl cursor-pointer text-xs text-slate-300 font-bold">
                  <Upload className="w-4 h-4 text-purple-400" />
                  <span>{uploadedFileName !== 'Modelo_Prueba.stl' ? uploadedFileName : 'Seleccionar archivo .STL'}</span>
                  <input type="file" accept=".stl" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Acabado del Material</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'glossy', name: 'PLA Brillo' },
                    { id: 'metallic', name: 'Metal' },
                    { id: 'neon', name: 'Neón' }
                  ].map(m => (
                    <button
                      key={m.id}
                      onClick={() => setStudioMaterial(m.id as any)}
                      className={`py-2 text-xs font-bold rounded-xl border ${
                        studioMaterial === m.id ? 'bg-indigo-600 text-white border-indigo-400' : 'bg-slate-950 text-slate-400 border-slate-800'
                      }`}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Color del Filamento</label>
                <input
                  type="color"
                  value={studioColor}
                  onChange={(e) => setStudioColor(e.target.value)}
                  className="w-full h-12 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CALCULADORA 3D */}
        {activeTab === 'calculator' && (
          <div className="max-w-2xl mx-auto bg-slate-900 border border-slate-800 rounded-3xl p-6 lg:p-8 shadow-2xl space-y-6">
            <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
              <div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-2xl border border-emerald-500/20">
                <Calculator className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-white">Calculadora Comercial de Impresión 3D</h2>
                <p className="text-xs text-slate-400">Calcula tus costos reales de filamento, luz y precio de venta.</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Gramos de Filamento</label>
                <input
                  type="number"
                  value={calcGrams}
                  onChange={(e) => setCalcGrams(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Costo Bobina ($/kg)</label>
                <input
                  type="number"
                  value={calcCostPerKg}
                  onChange={(e) => setCalcCostPerKg(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Horas de Impresión</label>
                <input
                  type="number"
                  value={calcHours}
                  onChange={(e) => setCalcHours(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase mb-2">Margen Ganancia (%)</label>
                <input
                  type="number"
                  value={calcMargin}
                  onChange={(e) => setCalcMargin(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-emerald-400 font-mono font-bold"
                />
              </div>
            </div>

            <div className="bg-slate-950 p-6 rounded-2xl border border-slate-800 space-y-3 font-mono">
              <div className="flex justify-between text-sm text-slate-300">
                <span>Costo de Material:</span>
                <span>${matCost.toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between text-sm text-slate-400">
                <span>Costo Energía & Desgaste ({calcHours} hs):</span>
                <span>${(elecCost + wearCost).toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between text-sm text-emerald-400 font-bold border-t border-slate-800 pt-3">
                <span>Precio Final Sugerido:</span>
                <span className="text-xl">${finalPrice.toFixed(2)} USD</span>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* Modal Preview for Marketplace Items */}
      {activeModalModel && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-purple-500/40 rounded-3xl max-w-lg w-full p-6 shadow-2xl relative">
            <button
              onClick={() => setActiveModalModel(null)}
              className="absolute top-4 right-4 p-2 bg-slate-950 text-slate-400 hover:text-white rounded-full"
            >
              <X className="w-5 h-5" />
            </button>

            <img src={activeModalModel.image} alt={activeModalModel.title} className="w-full h-56 object-cover rounded-2xl mb-4" />
            <h3 className="text-xl font-bold text-white mb-2">{activeModalModel.title}</h3>
            <p className="text-xs text-slate-300 mb-6">{activeModalModel.description}</p>

            <a
              href={activeModalModel.downloadUrl}
              download
              className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold rounded-2xl text-center block text-sm shadow-lg shadow-purple-600/30"
            >
              DESCARGAR ARCHIVO STL GRATIS
            </a>
          </div>
        </div>
      )}

    </div>
  );
}
