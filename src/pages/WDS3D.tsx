import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import * as THREE from 'three';
import { 
    Upload, Download, Trash2, Box as BoxIcon, Type, Scissors, Sparkles, 
    Save, FolderOpen, Plus, Minus, Palette, Layers, 
    ChevronDown, RefreshCw
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { STLLoader, OBJLoader, FBXLoader } from 'three-stdlib';

// ==========================================
// CUSTOM EXPORTERS (STL, OBJ, FBX, 3MF, ZIP)
// ==========================================

// Helper to calculate CRC32 for ZIP files
function crc32(data: Uint8Array): number {
    const table = [];
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let j = 0; j < 8; j++) {
            c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[i] = c;
    }
    let crc = 0 ^ (-1);
    for (let i = 0; i < data.length; i++) {
        crc = (crc >>> 8) ^ table[(crc ^ data[i]) & 0xFF];
    }
    return (crc ^ (-1)) >>> 0;
}

// Store-only ZIP Packer (no compression, extremely fast, compatible with slicers)
function createZipStore(files: { name: string; content: string | Uint8Array }[]): Blob {
    const encoder = new TextEncoder();
    const processed = files.map(f => {
        const nameBytes = encoder.encode(f.name);
        const dataBytes = typeof f.content === 'string' ? encoder.encode(f.content) : f.content;
        return {
            name: f.name,
            nameBytes,
            data: dataBytes,
            crc: crc32(dataBytes),
            size: dataBytes.length,
            localOffset: 0
        };
    });

    let localHeadersSize = 0;
    processed.forEach(f => {
        f.localOffset = localHeadersSize;
        localHeadersSize += 30 + f.nameBytes.length + f.size;
    });

    let centralDirSize = 0;
    processed.forEach(f => {
        centralDirSize += 46 + f.nameBytes.length;
    });

    const totalBufSize = localHeadersSize + centralDirSize + 22;
    const buffer = new ArrayBuffer(totalBufSize);
    const view = new DataView(buffer);
    const uint8 = new Uint8Array(buffer);

    let offset = 0;

    // 1. Write Local Headers
    processed.forEach(f => {
        view.setUint32(offset, 0x04034b50, true); // signature
        view.setUint16(offset + 4, 10, true);       // version needed
        view.setUint16(offset + 6, 0, true);        // flags
        view.setUint16(offset + 8, 0, true);        // store method
        view.setUint16(offset + 10, 0, true);       // mod time
        view.setUint16(offset + 12, 0, true);       // mod date
        view.setUint32(offset + 14, f.crc, true);   // crc-32
        view.setUint32(offset + 18, f.size, true);  // compressed size
        view.setUint32(offset + 22, f.size, true);  // uncompressed size
        view.setUint16(offset + 26, f.nameBytes.length, true);
        view.setUint16(offset + 28, 0, true);       // extra field
        offset += 30;

        uint8.set(f.nameBytes, offset);
        offset += f.nameBytes.length;

        uint8.set(f.data, offset);
        offset += f.size;
    });

    // 2. Write Central Directory Headers
    const centralDirOffset = offset;
    processed.forEach(f => {
        view.setUint32(offset, 0x02014b50, true); // signature
        view.setUint16(offset + 4, 20, true);       // version made
        view.setUint16(offset + 6, 10, true);       // version needed
        view.setUint16(offset + 8, 0, true);        // flags
        view.setUint16(offset + 10, 0, true);       // store method
        view.setUint16(offset + 12, 0, true);       // time
        view.setUint16(offset + 14, 0, true);       // date
        view.setUint32(offset + 16, f.crc, true);
        view.setUint32(offset + 20, f.size, true);
        view.setUint32(offset + 24, f.size, true);
        view.setUint16(offset + 28, f.nameBytes.length, true);
        view.setUint16(offset + 30, 0, true);       // extra field
        view.setUint16(offset + 32, 0, true);       // comment
        view.setUint16(offset + 34, 0, true);       // disk number start
        view.setUint16(offset + 36, 0, true);       // internal attr
        view.setUint32(offset + 38, 0, true);       // external attr
        view.setUint32(offset + 42, f.localOffset, true); // local header offset
        offset += 46;

        uint8.set(f.nameBytes, offset);
        offset += f.nameBytes.length;
    });

    // 3. End of Central Directory
    view.setUint32(offset, 0x06054b50, true); // signature
    view.setUint16(offset + 4, 0, true);       // disk number
    view.setUint16(offset + 6, 0, true);       // central dir disk
    view.setUint16(offset + 8, processed.length, true);  // disk entries
    view.setUint16(offset + 10, processed.length, true); // total entries
    view.setUint32(offset + 12, centralDirSize, true); // central dir size
    view.setUint32(offset + 16, centralDirOffset, true); // central dir offset
    view.setUint16(offset + 20, 0, true);       // comment size

    return new Blob([buffer], { type: 'application/octet-stream' });
}

// STL Binary Exporter: converts geometries with matrices into a printable STL
function exportToSTLBinary(geometries: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; isHole?: boolean }[]): Blob {
    const activeGeoms = geometries.filter(g => !g.isHole); // Only export solid geometry
    let totalTriangles = 0;
    const processed: any[] = [];

    activeGeoms.forEach(item => {
        // Convert to non-indexed to simplify polygon iteration
        const geom = item.geometry.index ? item.geometry.toNonIndexed() : item.geometry.clone();
        const pos = geom.attributes.position;
        if (pos) {
            const count = pos.count;
            totalTriangles += count / 3;
            processed.push({ geom, pos, count, matrix: item.matrix });
        }
    });

    const bufferSize = 80 + 4 + totalTriangles * 50;
    const buffer = new ArrayBuffer(bufferSize);
    const view = new DataView(buffer);

    // Header (80 bytes)
    const headerStr = "WDS 3D Creator STL Export - Watertight";
    for (let i = 0; i < 80; i++) {
        view.setUint8(i, i < headerStr.length ? headerStr.charCodeAt(i) : 0);
    }

    // Triangle Count (4 bytes)
    view.setUint32(80, totalTriangles, true);

    let offset = 84;
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const v3 = new THREE.Vector3();

    processed.forEach(p => {
        const { pos, count, matrix } = p;
        for (let i = 0; i < count; i += 3) {
            v1.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(matrix);
            v2.set(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1)).applyMatrix4(matrix);
            v3.set(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2)).applyMatrix4(matrix);

            // Compute normal
            const ux = v2.x - v1.x, uy = v2.y - v1.y, uz = v2.z - v1.z;
            const vx = v3.x - v1.x, vy = v3.y - v1.y, vz = v3.z - v1.z;
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            const len = Math.sqrt(nx*nx + ny*ny + nz*nz);
            const nnx = len > 0 ? nx/len : 0;
            const nny = len > 0 ? ny/len : 0;
            const nnz = len > 0 ? nz/len : 0;

            // Write normal
            view.setFloat32(offset, nnx, true);
            view.setFloat32(offset + 4, nny, true);
            view.setFloat32(offset + 8, nnz, true);

            // Write vertices
            view.setFloat32(offset + 12, v1.x, true);
            view.setFloat32(offset + 16, v1.y, true);
            view.setFloat32(offset + 20, v1.z, true);

            view.setFloat32(offset + 24, v2.x, true);
            view.setFloat32(offset + 28, v2.y, true);
            view.setFloat32(offset + 32, v2.z, true);

            view.setFloat32(offset + 36, v3.x, true);
            view.setFloat32(offset + 40, v3.y, true);
            view.setFloat32(offset + 44, v3.z, true);

            // Attribute byte count
            view.setUint16(offset + 48, 0, true);

            offset += 50;
        }
        p.geom.dispose();
    });

    return new Blob([buffer], { type: 'application/octet-stream' });
}

// OBJ Exporter
function exportToOBJ(geometries: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; isHole?: boolean; name?: string }[]): Blob {
    let objText = "# WDS 3D Creator OBJ Export\n";
    let vertexOffset = 1;

    geometries.forEach((item, index) => {
        if (item.isHole) return; // Skip holes

        objText += `\ng ${item.name || `component_${index}`}\n`;
        const geom = item.geometry.index ? item.geometry.toNonIndexed() : item.geometry.clone();
        const pos = geom.attributes.position;
        if (!pos) return;

        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
            v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(item.matrix);
            objText += `v ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}\n`;
        }

        // Output faces (every 3 vertices is a triangle in non-indexed)
        for (let i = 0; i < pos.count; i += 3) {
            const v1 = i + vertexOffset;
            const v2 = i + 1 + vertexOffset;
            const v3 = i + 2 + vertexOffset;
            objText += `f ${v1} ${v2} ${v3}\n`;
        }

        vertexOffset += pos.count;
        geom.dispose();
    });

    return new Blob([objText], { type: 'text/plain' });
}

// FBX ASCII Exporter
function exportToFBX(geometries: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; isHole?: boolean; name?: string }[]): Blob {
    let fbxText = `; FBX 7.4.0 ASCII Export\n; Generated by WDS 3D Creator\n\n`;
    fbxText += `FBXHeaderExtension: {\n\tFBXHeaderVersion: 1003\n\tFBXVersion: 7400\n}\n\n`;
    fbxText += `Objects: {\n`;

    let geomId = 1000;
    let modelId = 2000;

    geometries.forEach((item, index) => {
        if (item.isHole) return;

        const name = item.name || `Object_${index}`;
        const geom = item.geometry.index ? item.geometry.toNonIndexed() : item.geometry.clone();
        const pos = geom.attributes.position;
        if (!pos) return;

        const verts: string[] = [];
        const indices: string[] = [];

        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
            v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(item.matrix);
            verts.push(`${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`);
        }

        // FBX indices: last index of each triangle is negative: index = ~originalIndex (bitwise NOT)
        for (let i = 0; i < pos.count; i += 3) {
            indices.push(`${i},${i+1},${(i+2) ^ -1}`);
        }

        fbxText += `\tGeometry: ${geomId}, "Geometry::", "Mesh" {\n`;
        fbxText += `\t\tVertices: *${pos.count * 3} {\n\t\t\ta: ${verts.join(',')}\n\t\t}\n`;
        fbxText += `\t\tPolygonVertexIndex: *${indices.length * 3} {\n\t\t\ta: ${indices.join(',')}\n\t\t}\n`;
        fbxText += `\t}\n`;

        fbxText += `\tModel: ${modelId}, "Model::${name}", "Mesh" {\n`;
        fbxText += `\t\tVersion: 232\n`;
        fbxText += `\t\tProperties70: {\n`;
        fbxText += `\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",0.0,0.0,0.0\n`;
        fbxText += `\t\t}\n`;
        fbxText += `\t}\n`;

        geomId++;
        modelId++;
        geom.dispose();
    });

    fbxText += `}\n`;
    return new Blob([fbxText], { type: 'text/plain' });
}

// 3MF Exporter (creates a clean XML inside a ZIP archive)
function exportTo3MF(geometries: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; isHole?: boolean; name?: string }[]): Blob {
    let modelXML = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    modelXML += `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n`;
    modelXML += `\t<metadata name="Title">WDS 3D Assembly</metadata>\n`;
    modelXML += `\t<metadata name="Designer">WDS 3D Creator</metadata>\n`;
    modelXML += `\t<resources>\n`;

    let objId = 1;
    const itemsList: number[] = [];

    geometries.forEach((item, index) => {
        if (item.isHole) return;

        const geom = item.geometry.index ? item.geometry.toNonIndexed() : item.geometry.clone();
        const pos = geom.attributes.position;
        if (!pos) return;

        modelXML += `\t\t<object id="${objId}" type="model" name="${item.name || `part_${index}`}">\n`;
        modelXML += `\t\t\t<mesh>\n`;
        modelXML += `\t\t\t\t<vertices>\n`;

        const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
            v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(item.matrix);
            modelXML += `\t\t\t\t\t<vertex x="${v.x.toFixed(4)}" y="${v.y.toFixed(4)}" z="${v.z.toFixed(4)}"/>\n`;
        }

        modelXML += `\t\t\t\t</vertices>\n`;
        modelXML += `\t\t\t\t<triangles>\n`;

        for (let i = 0; i < pos.count; i += 3) {
            modelXML += `\t\t\t\t\t<triangle v1="${i}" v2="${i+1}" v3="${i+2}"/>\n`;
        }

        modelXML += `\t\t\t\t</triangles>\n`;
        modelXML += `\t\t\t</mesh>\n`;
        modelXML += `\t\t</object>\n`;

        itemsList.push(objId);
        objId++;
        geom.dispose();
    });

    modelXML += `\t</resources>\n`;
    modelXML += `\t<build>\n`;
    itemsList.forEach(id => {
        modelXML += `\t\t<item objectid="${id}"/>\n`;
    });
    modelXML += `\t</build>\n`;
    modelXML += `</model>\n`;

    // 3MF structure files
    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n\t<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n\t<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n</Types>\n`;
    const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n\t<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n`;

    // Pack inside ZIP
    const zipBlob = createZipStore([
        { name: '[Content_Types].xml', content: contentTypes },
        { name: '_rels/.rels', content: rels },
        { name: '3D/3dmodel.model', content: modelXML }
    ]);

    return zipBlob;
}


// ==========================================
// TRANSLATIONS DICTIONARY (SPANISH & ENGLISH)
// ==========================================
const localT = {
    es: {
        title: "Diseñador WDS 3D",
        subtitle: "Estudio de Llaveros, Vóxeles y Ensamblador CAD Premium",
        back: "Volver al Inicio",
        tabs: {
            image: "Imagen a Llavero",
            voxel: "MagicaVoxel (Bloques)",
            cad: "Ensamblador CAD (Tinkercad)",
            slice: "Herramienta de Corte & IA"
        },
        imageMode: {
            title: "Cargar Silueta o Logotipo",
            dragDrop: "Arrastra y suelta tu imagen PNG/JPG o haz clic para subir",
            colorsFound: "Colores Detectados (Agrupación de Capas)",
            res: "Resolución de Malla (Píxeles)",
            maxColors: "Cant. de Colores Máximos",
            basePlate: "Base del Llavero",
            baseNone: "Sin Base (Solo Dibujo)",
            baseSilhouette: "Contorno (Silueta Expandida)",
            baseRect: "Placa Rectangular",
            baseCircle: "Placa Circular",
            baseRounded: "Placa Redondeada",
            thickness: "Grosor (mm)",
            padding: "Margen Extra (mm)",
            loopTitle: "Aro para Llavero",
            loopPos: "Posición del Aro",
            posNone: "Sin Aro",
            posNorth: "Norte",
            posSouth: "Sur",
            posEast: "Este",
            posWest: "Oeste",
            loopSize: "Diámetro Aro (mm)",
            loopHole: "Diámetro Agujero (mm)",
            loopThickness: "Espesor Aro (mm)",
            height: "Altura Extrusión (mm)",
            isHole: "¿Es Agujero?",
            refresh: "Procesar Imagen"
        },
        voxelMode: {
            title: "Modelado por Vóxeles",
            gridSize: "Tamaño Grilla",
            toolDraw: "Dibujar (Añadir)",
            toolErase: "Borrar (Quitar)",
            toolPaint: "Pintar",
            toolPicker: "Gotero",
            clearGrid: "Limpiar Lienzo",
            colorPalette: "Paleta de Colores",
            currentLayer: "Capa Z Actual",
            voxelizeDesc: "Dibuja bloques 3D píxel a píxel. Al terminar, agrégalo a tu ensamblaje CAD."
        },
        cadMode: {
            title: "Ensamblador Tinkercad / SketchUp",
            addShapes: "Añadir Formas / Texto",
            cube: "Cubo",
            cylinder: "Cilindro",
            sphere: "Esfera",
            torus: "Aro (Torus)",
            text: "Texto 3D",
            textPlaceholder: "Escribe tu texto...",
            properties: "Propiedades del Objeto",
            position: "Posición (mm)",
            dimensions: "Dimensiones (mm)",
            rotation: "Rotación (grados)",
            color: "Color del Objeto",
            isHole: "¿Es un Hueco? (Corte)",
            duplicate: "Duplicar",
            delete: "Eliminar",
            noSelected: "Ningún objeto seleccionado. Haz clic en un objeto en el Canvas 3D para editarlo.",
            convertVoxel: "Convertir a Vóxeles (Booleano Perfecto)",
            convertVoxelTooltip: "Convierte todo tu diseño en una grilla de bloques para realizar cortes y uniones perfectas por vóxeles."
        },
        sliceMode: {
            title: "Cortadora de Modelos & IA",
            desc: "Sube un archivo 3D (STL, OBJ, FBX) para realizar cortes planos y dividir piezas fácilmente para impresión 3D.",
            uploadModel: "Subir Modelo 3D (STL/OBJ/FBX)",
            cutPlane: "Plano de Corte (Altura Z)",
            btnCut: "Cortar Pieza",
            aiTitle: "Recomendaciones del Asistente de IA",
            aiDesc: "La IA analiza la estructura geométrica de tu modelo para detectar articulaciones, cuellos o puntos ideales de encastre para corte.",
            aiAnalyzing: "IA analizando geometría...",
            aiSuggestCut: "Sugerir corte en cuello / cabeza (Z = {h}mm)",
            aiSuggestBase: "Sugerir base de adherencia (Z = {h}mm)",
            aiSuggestMid: "Sugerir división simétrica en mitad (Z = {h}mm)",
            noModel: "Sube un modelo para activar el corte y la IA."
        },
        exports: {
            title: "Exportar & Descargar",
            stl: "STL Impresión 3D",
            obj: "OBJ (Multi-parte)",
            fbx: "FBX (Intercambio)",
            "3mf": "3MF (Cura/Bambu)",
            project: "Proyecto (.wds3d)",
            saveLocal: "Guardar en LocalStorage",
            loadLocal: "Cargar Borrador Local",
            saveSuccess: "¡Proyecto guardado con éxito en el navegador!",
            loadSuccess: "¡Borrador cargado correctamente!",
            noDraft: "No hay borradores guardados."
        }
    },
    en: {
        title: "WDS 3D Designer",
        subtitle: "Premium Keychain, Voxel & CAD Assembly Studio",
        back: "Back to Home",
        tabs: {
            image: "Image to Keychain",
            voxel: "MagicaVoxel (Blocks)",
            cad: "CAD Assembly (Tinkercad)",
            slice: "Slicing & AI Tool"
        },
        imageMode: {
            title: "Upload Silhouette or Logo",
            dragDrop: "Drag & drop PNG/JPG image here, or click to upload",
            colorsFound: "Detected Colors (Layered Groups)",
            res: "Mesh Resolution (Pixels)",
            maxColors: "Max Colors Quantity",
            basePlate: "Keychain Base",
            baseNone: "No Base (Drawing Only)",
            baseSilhouette: "Contour (Dilated Silhouette)",
            baseRect: "Rectangular Plate",
            baseCircle: "Circular Plate",
            baseRounded: "Rounded Plate",
            thickness: "Thickness (mm)",
            padding: "Extra Padding (mm)",
            loopTitle: "Keychain Ring",
            loopPos: "Ring Position",
            posNone: "No Ring",
            posNorth: "North",
            posSouth: "South",
            posEast: "East",
            posWest: "West",
            loopSize: "Ring Diameter (mm)",
            loopHole: "Hole Diameter (mm)",
            loopThickness: "Ring Thickness (mm)",
            height: "Extrusion Height (mm)",
            isHole: "Is Hole?",
            refresh: "Process Image"
        },
        voxelMode: {
            title: "Voxel Modeling",
            gridSize: "Grid Size",
            toolDraw: "Draw (Add)",
            toolErase: "Erase (Remove)",
            toolPaint: "Paint",
            toolPicker: "Eyedropper",
            clearGrid: "Clear Canvas",
            colorPalette: "Color Palette",
            currentLayer: "Current Z Layer",
            voxelizeDesc: "Draw 3D blocks pixel-by-pixel. When finished, add it to your CAD assembly."
        },
        cadMode: {
            title: "Tinkercad / SketchUp Assembler",
            addShapes: "Add Shapes / Text",
            cube: "Cube",
            cylinder: "Cylinder",
            sphere: "Sphere",
            torus: "Ring (Torus)",
            text: "3D Text",
            textPlaceholder: "Type your text...",
            properties: "Object Properties",
            position: "Position (mm)",
            dimensions: "Dimensions (mm)",
            rotation: "Rotation (deg)",
            color: "Object Color",
            isHole: "Is a Hole? (Cut)",
            duplicate: "Duplicate",
            delete: "Delete",
            noSelected: "No object selected. Click an object in the 3D Canvas to edit.",
            convertVoxel: "Convert to Voxels (Perfect Boolean)",
            convertVoxelTooltip: "Convert your whole design into a voxel block grid to perform perfect voxel-based cuts and unions."
        },
        sliceMode: {
            title: "Model Cutter & AI",
            desc: "Upload a 3D file (STL, OBJ, FBX) to perform flat plane cuts and split pieces easily for 3D printing.",
            uploadModel: "Upload 3D Model (STL/OBJ/FBX)",
            cutPlane: "Cutting Plane (Z Height)",
            btnCut: "Cut Part",
            aiTitle: "AI Assistant Recommendations",
            aiDesc: "The AI analyzes the geometric structure of your model to detect joints, necks, or ideal fitting points for cutting.",
            aiAnalyzing: "AI analyzing geometry...",
            aiSuggestCut: "Suggest cut at neck / head (Z = {h}mm)",
            aiSuggestBase: "Suggest bed adhesion cut (Z = {h}mm)",
            aiSuggestMid: "Suggest symmetrical half split (Z = {h}mm)",
            noModel: "Upload a model to activate cutting and AI."
        },
        exports: {
            title: "Export & Download",
            stl: "STL 3D Print",
            obj: "OBJ (Multi-part)",
            fbx: "FBX (Exchange)",
            "3mf": "3MF (Cura/Bambu)",
            project: "Project (.wds3d)",
            saveLocal: "Save to LocalStorage",
            loadLocal: "Load Local Draft",
            saveSuccess: "Project saved successfully in the browser!",
            loadSuccess: "Draft loaded successfully!",
            noDraft: "No saved drafts."
        }
    }
};

// Interface for CAD objects
interface CADObject {
    id: string;
    type: 'box' | 'cylinder' | 'sphere' | 'torus' | 'text' | 'imageMesh' | 'voxelMesh';
    position: [number, number, number];
    rotation: [number, number, number]; // in degrees
    scale: [number, number, number]; // in mm
    color: string;
    isHole: boolean;
    text?: string;
    // For imported files or sliced meshes
    geometry?: THREE.BufferGeometry;
    name?: string;
}

// Preset voxel colors
const VOXEL_COLORS = [
    '#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', 
    '#ffff00', '#ff00ff', '#00ffff', '#ffa500', '#800080', 
    '#a52a2a', '#808080', '#e0b0ff', '#ffe4c4', '#2e8b57'
];

export default function WDS3D() {
    const { language } = useLanguage();
    const t = language === 'es' ? localT.es : localT.en;

    // Workspace modes: 'image' | 'voxel' | 'cad' | 'slice'
    const [activeTab, setActiveTab] = useState<'image' | 'voxel' | 'cad' | 'slice'>('image');

    // Shared States
    const [cadObjects, setCadObjects] = useState<CADObject[]>([]);
    const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);

    // ==========================================
    // TAB 1: IMAGE TO KEYCHAIN STATE & LOGIC
    // ==========================================
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [imageRes, setImageRes] = useState<number>(64);
    const [maxColors, setMaxColors] = useState<number>(5);
    const [detectedColors, setDetectedColors] = useState<{ color: string; height: number; enabled: boolean }[]>([]);
    
    // Base plate configurations
    const [baseShape, setBaseShape] = useState<'none' | 'silhouette' | 'rect' | 'circle' | 'rounded'>('silhouette');
    const [baseThickness, setBaseThickness] = useState<number>(2.0);
    const [basePadding, setBasePadding] = useState<number>(3.0);
    const [baseColor, setBaseColor] = useState<string>('#27272a');

    // Ring configurations
    const [ringPos, setRingPos] = useState<'none' | 'north' | 'south' | 'east' | 'west'>('north');
    const [ringOuterDia, setRingOuterDia] = useState<number>(12.0);
    const [ringInnerDia, setRingInnerDia] = useState<number>(7.0);
    const [ringThickness, setRingThickness] = useState<number>(3.0);

    // Dynamic Image Mesh Cache
    const [imageMeshGeom, setImageMeshGeom] = useState<THREE.BufferGeometry | null>(null);
    const [isProcessingImage, setIsProcessingImage] = useState<boolean>(false);

    // ==========================================
    // TAB 2: VOXEL EDITOR STATE & LOGIC
    // ==========================================
    const [voxelGridSize, setVoxelGridSize] = useState<number>(16); // 16x16x16
    const [voxels, setVoxels] = useState<Map<string, string>>(new Map()); // key: 'x,y,z' -> val: '#color'
    const [voxelColor, setVoxelColor] = useState<string>('#ffa500');
    const [voxelTool, setVoxelTool] = useState<'draw' | 'erase' | 'paint' | 'picker'>('draw');
    const [voxelActiveZ, setVoxelActiveZ] = useState<number>(0);
    const [voxelMeshGeom, setVoxelMeshGeom] = useState<THREE.BufferGeometry | null>(null);

    // ==========================================
    // TAB 4: SLICING / CUTTER & IA STATE & LOGIC
    // ==========================================
    const [uploadedFile, setUploadedFile] = useState<File | null>(null);
    const [uploadedGeom, setUploadedGeom] = useState<THREE.BufferGeometry | null>(null);
    const [uploadedName, setUploadedName] = useState<string>('');
    const [sliceZHeight, setSliceZHeight] = useState<number>(0);

    // AI suggestions
    const [aiSuggestions, setAiSuggestions] = useState<{ height: number; type: 'neck' | 'base' | 'mid'; description: string }[]>([]);
    const [isAiAnalyzing, setIsAiAnalyzing] = useState<boolean>(false);

    // References
    const fileInputRef = useRef<HTMLInputElement>(null);
    const sliceFileInputRef = useRef<HTMLInputElement>(null);

    // ==========================================
    // LOCAL STORAGE SAVE / LOAD SYSTEM
    // ==========================================
    const handleSaveDraft = () => {
        const projectData = {
            cadObjects: cadObjects.map(obj => ({
                id: obj.id,
                type: obj.type,
                position: obj.position,
                rotation: obj.rotation,
                scale: obj.scale,
                color: obj.color,
                isHole: obj.isHole,
                text: obj.text
            })),
            voxels: Array.from(voxels.entries()),
            voxelGridSize,
            imageSettings: {
                imageRes,
                maxColors,
                baseShape,
                baseThickness,
                basePadding,
                baseColor,
                ringPos,
                ringOuterDia,
                ringInnerDia,
                ringThickness,
                imageUrl,
                detectedColors
            }
        };
        localStorage.setItem('wds3d_draft', JSON.stringify(projectData));
        alert(t.exports.saveSuccess);
    };

    const handleLoadDraft = () => {
        const raw = localStorage.getItem('wds3d_draft');
        if (!raw) {
            alert(t.exports.noDraft);
            return;
        }
        try {
            const data = JSON.parse(raw);
            if (data.cadObjects) setCadObjects(data.cadObjects);
            if (data.voxelGridSize) setVoxelGridSize(data.voxelGridSize);
            if (data.voxels) setVoxels(new Map(data.voxels));
            if (data.imageSettings) {
                const img = data.imageSettings;
                setImageRes(img.imageRes || 64);
                setMaxColors(img.maxColors || 5);
                setBaseShape(img.baseShape || 'silhouette');
                setBaseThickness(img.baseThickness || 2.0);
                setBasePadding(img.basePadding || 3.0);
                setBaseColor(img.baseColor || '#27272a');
                setRingPos(img.ringPos || 'north');
                setRingOuterDia(img.ringOuterDia || 12);
                setRingInnerDia(img.ringInnerDia || 7);
                setRingThickness(img.ringThickness || 3);
                setImageUrl(img.imageUrl || null);
                setDetectedColors(img.detectedColors || []);
            }
            alert(t.exports.loadSuccess);
        } catch (e) {
            console.error(e);
            alert("Error al cargar borrador.");
        }
    };

    // ==========================================
    // COLOR CLUSTERING (K-MEANS PROXIMITY)
    // ==========================================
    const extractColorsAndBuildMesh = (imgUrl: string) => {
        setIsProcessingImage(true);
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = imageRes;
            canvas.height = imageRes;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                setIsProcessingImage(false);
                return;
            }
            ctx.drawImage(img, 0, 0, imageRes, imageRes);
            const imgData = ctx.getImageData(0, 0, imageRes, imageRes);
            const pixels = imgData.data;

            // 1. Gather all solid pixels (A > 50)
            const rgbList: {r: number, g: number, b: number}[] = [];
            for (let i = 0; i < pixels.length; i += 4) {
                const a = pixels[i + 3];
                if (a > 50) {
                    rgbList.push({ r: pixels[i], g: pixels[i+1], b: pixels[i+2] });
                }
            }

            // 2. Perform clustering (quantization)
            // Simple center-gathering: find dominant colors
            const clusters: { r: number; g: number; b: number; count: number }[] = [];
            rgbList.forEach(p => {
                let found = false;
                for (let c of clusters) {
                    const dist = Math.sqrt(Math.pow(p.r - c.r, 2) + Math.pow(p.g - c.g, 2) + Math.pow(p.b - c.b, 2));
                    if (dist < 45) { // Proximity threshold
                        c.r = (c.r * c.count + p.r) / (c.count + 1);
                        c.g = (c.g * c.count + p.g) / (c.count + 1);
                        c.b = (c.b * c.count + p.b) / (c.count + 1);
                        c.count++;
                        found = true;
                        break;
                    }
                }
                if (!found && clusters.length < maxColors) {
                    clusters.push({ ...p, count: 1 });
                }
            });

            // Sort by frequency and map to hex strings
            clusters.sort((a, b) => b.count - a.count);
            const colorsList = clusters.map(c => {
                const hex = "#" + [Math.round(c.r), Math.round(c.g), Math.round(c.b)].map(x => {
                    const h = x.toString(16);
                    return h.length === 1 ? '0' + h : h;
                }).join('');
                return { color: hex, height: 3.5, enabled: true };
            });

            setDetectedColors(colorsList);
            buildKeychainGeometry(imgData, colorsList);
            setIsProcessingImage(false);
        };
        img.onerror = () => {
            setIsProcessingImage(false);
            alert("Error al cargar la imagen.");
        };
        img.src = imgUrl;
    };

    // ==========================================
    // KEYCHAIN GEOMETRY GENERATOR (WATERTIGHT)
    // ==========================================
    const buildKeychainGeometry = (imgData: ImageData, colorsList: { color: string; height: number; enabled: boolean }[]) => {
        const { width, height, data: pixels } = imgData;
        const heights = Array(width).fill(0).map(() => Array(height).fill(0));
        const colorGrid = Array(width).fill(0).map(() => Array(height).fill(''));
        const rad = Math.max(1, Math.round(basePadding / (50 / width))); // Convert padding in mm to pixel radius

        // Helper to convert hex to RGB distance
        const hexToRgb = (hex: string) => {
            const r = parseInt(hex.slice(1, 3), 16);
            const g = parseInt(hex.slice(3, 5), 16);
            const b = parseInt(hex.slice(5, 7), 16);
            return { r, g, b };
        };

        // 1. Map pixels to height & color grid
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const idx = (y * width + x) * 4;
                const r = pixels[idx];
                const g = pixels[idx+1];
                const b = pixels[idx+2];
                const a = pixels[idx+3];

                if (a > 50) {
                    // Find closest color in list
                    let closestColor = colorsList[0]?.color || '#ffffff';
                    let minDist = Infinity;
                    colorsList.forEach(c => {
                        if (!c.enabled) return;
                        const rgb = hexToRgb(c.color);
                        const dist = Math.sqrt(Math.pow(r - rgb.r, 2) + Math.pow(g - rgb.g, 2) + Math.pow(b - rgb.b, 2));
                        if (dist < minDist) {
                            minDist = dist;
                            closestColor = c.color;
                        }
                    });

                    // Assign layer height based on color
                    const layer = colorsList.find(c => c.color === closestColor);
                    heights[x][y] = layer ? layer.height : 2.0;
                    colorGrid[x][y] = closestColor;
                }
            }
        }

        // Apply Dilation (Border padding) to build Silhouette Base Plate
        const isBaseGrid = Array(width).fill(0).map(() => Array(height).fill(false));
        if (baseShape === 'silhouette' && baseThickness > 0) {
            for (let x = 0; x < width; x++) {
                for (let y = 0; y < height; y++) {
                    if (heights[x][y] > 0) {
                        // Mark neighbors in radius
                        for (let dx = -rad; dx <= rad; dx++) {
                            for (let dy = -rad; dy <= rad; dy++) {
                                const nx = x + dx;
                                const ny = y + dy;
                                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                                    isBaseGrid[nx][ny] = true;
                                }
                            }
                        }
                    }
                }
            }
        }

        // Apply standard shapes base plate (rect, circle)
        if (baseThickness > 0) {
            for (let x = 0; x < width; x++) {
                for (let y = 0; y < height; y++) {
                    const px = (x / width) - 0.5;
                    const py = (y / height) - 0.5;
                    let inBase = false;

                    if (baseShape === 'rect') {
                        inBase = true; // fill entire box
                    } else if (baseShape === 'circle') {
                        inBase = (px*px + py*py <= 0.25);
                    } else if (baseShape === 'rounded') {
                        const borderDist = Math.min(Math.min(x, width - 1 - x), Math.min(y, height - 1 - y));
                        inBase = borderDist > rad / 2 || (px*px + py*py <= 0.22);
                    }

                    if (inBase) {
                        heights[x][y] = Math.max(heights[x][y], baseThickness);
                        if (!colorGrid[x][y]) colorGrid[x][y] = baseColor;
                    }
                }
            }
        }

        // Draw Silhouette Base Plate to the height grid
        if (baseShape === 'silhouette' && baseThickness > 0) {
            for (let x = 0; x < width; x++) {
                for (let y = 0; y < height; y++) {
                    if (isBaseGrid[x][y]) {
                        heights[x][y] = Math.max(heights[x][y], baseThickness);
                        if (!colorGrid[x][y]) colorGrid[x][y] = baseColor;
                    }
                }
            }
        }

        // Generate geometry vertices and faces
        // We will scale it so it is 50mm wide in 3D
        const gridScale = 50.0; // 50mm size
        const pxSize = gridScale / width;
        const centerOffset = gridScale / 2;

        const vertices: number[] = [];
        const colorsArr: number[] = [];
        const indices: number[] = [];

        let vertCounter = 0;

        const addQuad = (v0: number[], v1: number[], v2: number[], v3: number[], col: THREE.Color) => {
            vertices.push(...v0, ...v1, ...v2, ...v3);
            for (let i = 0; i < 4; i++) {
                colorsArr.push(col.r, col.g, col.b);
            }
            indices.push(
                vertCounter, vertCounter + 1, vertCounter + 2,
                vertCounter, vertCounter + 2, vertCounter + 3
            );
            vertCounter += 4;
        };

        const threeCol = new THREE.Color();

        for (let x = 0; x < width; x++) {
            for (let y = 0; y < height; y++) {
                const hVal = heights[x][y];
                if (hVal <= 0) continue;

                const cHex = colorGrid[x][y] || '#ffffff';
                threeCol.set(cHex);

                const x0 = x * pxSize - centerOffset;
                const x1 = (x + 1) * pxSize - centerOffset;
                const y0 = centerOffset - (y + 1) * pxSize; // Flip Y for 3D coordinates
                const y1 = centerOffset - y * pxSize;

                // 1. Top face (Z = hVal)
                addQuad(
                    [x0, y0, hVal],
                    [x1, y0, hVal],
                    [x1, y1, hVal],
                    [x0, y1, hVal],
                    threeCol
                );

                // 2. Bottom face (Z = 0, face down)
                addQuad(
                    [x0, y1, 0],
                    [x1, y1, 0],
                    [x1, y0, 0],
                    [x0, y0, 0],
                    threeCol
                );

                // 3. Side walls (X & Y neighbors)
                // Left neighbor (x-1)
                const leftH = (x > 0) ? heights[x-1][y] : 0;
                if (leftH < hVal) {
                    addQuad(
                        [x0, y0, leftH],
                        [x0, y1, leftH],
                        [x0, y1, hVal],
                        [x0, y0, hVal],
                        threeCol
                    );
                }

                // Right neighbor (x+1)
                const rightH = (x < width - 1) ? heights[x+1][y] : 0;
                if (rightH < hVal) {
                    addQuad(
                        [x1, y0, hVal],
                        [x1, y1, hVal],
                        [x1, y1, rightH],
                        [x1, y0, rightH],
                        threeCol
                    );
                }

                // Top neighbor (y-1)
                const topH = (y > 0) ? heights[x][y-1] : 0;
                if (topH < hVal) {
                    addQuad(
                        [x0, y1, topH],
                        [x1, y1, topH],
                        [x1, y1, hVal],
                        [x0, y1, hVal],
                        threeCol
                    );
                }

                // Bottom neighbor (y+1)
                const botH = (y < height - 1) ? heights[x][y+1] : 0;
                if (botH < hVal) {
                    addQuad(
                        [x0, y0, hVal],
                        [x1, y0, hVal],
                        [x1, y0, botH],
                        [x0, y0, botH],
                        threeCol
                    );
                }
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colorsArr, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        setImageMeshGeom(geometry);
    };

    // ==========================================
    // VOXEL MESH BUILDER (WATERTIGHT/OPTIMIZED)
    // ==========================================
    const rebuildVoxelMesh = () => {
        const vertices: number[] = [];
        const colorsArr: number[] = [];
        const indices: number[] = [];
        let vertCounter = 0;

        const size = voxelGridSize;
        const boxSize = 2.0; // 2mm each voxel
        const offsetVal = (size * boxSize) / 2;

        const addFace = (v0: number[], v1: number[], v2: number[], v3: number[], col: THREE.Color) => {
            vertices.push(...v0, ...v1, ...v2, ...v3);
            for (let i = 0; i < 4; i++) {
                colorsArr.push(col.r, col.g, col.b);
            }
            indices.push(
                vertCounter, vertCounter + 1, vertCounter + 2,
                vertCounter, vertCounter + 2, vertCounter + 3
            );
            vertCounter += 4;
        };

        const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
        const threeCol = new THREE.Color();

        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
                for (let z = 0; z < size; z++) {
                    const color = voxels.get(key(x, y, z));
                    if (!color) continue;

                    threeCol.set(color);

                    const x0 = x * boxSize - offsetVal;
                    const x1 = (x + 1) * boxSize - offsetVal;
                    const y0 = y * boxSize - offsetVal;
                    const y1 = (y + 1) * boxSize - offsetVal;
                    const z0 = z * boxSize;
                    const z1 = (z + 1) * boxSize;

                    // Right face (+X)
                    if (!voxels.has(key(x+1, y, z))) {
                        addFace([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], threeCol);
                    }
                    // Left face (-X)
                    if (!voxels.has(key(x-1, y, z))) {
                        addFace([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], threeCol);
                    }
                    // Top face (+Y)
                    if (!voxels.has(key(x, y+1, z))) {
                        addFace([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], threeCol);
                    }
                    // Bottom face (-Y)
                    if (!voxels.has(key(x, y-1, z))) {
                        addFace([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], threeCol);
                    }
                    // Front face (+Z)
                    if (!voxels.has(key(x, y, z+1))) {
                        addFace([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], threeCol);
                    }
                    // Back face (-Z)
                    if (!voxels.has(key(x, y, z-1))) {
                        addFace([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], threeCol);
                    }
                }
            }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colorsArr, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();

        setVoxelMeshGeom(geometry);
    };

    // Rebuild voxels when map or size changes
    useEffect(() => {
        rebuildVoxelMesh();
    }, [voxels, voxelGridSize]);

    const handleVoxelPaint = (x: number, y: number, z: number) => {
        const key = `${x},${y},${z}`;
        const newVoxels = new Map(voxels);

        if (voxelTool === 'draw') {
            newVoxels.set(key, voxelColor);
        } else if (voxelTool === 'erase') {
            newVoxels.delete(key);
        } else if (voxelTool === 'paint') {
            if (newVoxels.has(key)) newVoxels.set(key, voxelColor);
        } else if (voxelTool === 'picker') {
            const col = newVoxels.get(key);
            if (col) setVoxelColor(col);
        }
        setVoxels(newVoxels);
    };

    // Add Voxel Mesh or Image Mesh component to CAD Assembly
    const addVoxelToCAD = () => {
        if (!voxelMeshGeom || voxels.size === 0) return;
        const newObj: CADObject = {
            id: 'voxel_' + Date.now(),
            type: 'voxelMesh',
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1], // default
            color: '#ffffff',
            isHole: false,
            geometry: voxelMeshGeom.clone(),
            name: 'Vóxeles 3D'
        };
        setCadObjects([...cadObjects, newObj]);
        setActiveTab('cad');
    };

    const addImageToCAD = () => {
        if (!imageMeshGeom) return;
        const newObj: CADObject = {
            id: 'image_' + Date.now(),
            type: 'imageMesh',
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            color: '#ffffff',
            isHole: false,
            geometry: imageMeshGeom.clone(),
            name: 'Llavero de Imagen'
        };
        setCadObjects([...cadObjects, newObj]);
        setActiveTab('cad');
    };

    // ==========================================
    // CAD OPERATIONS (TINKERCAD / SKETCHUP STYLE)
    // ==========================================
    const addCADShape = (type: CADObject['type'], textStr?: string) => {
        const id = `${type}_${Date.now()}`;
        const scale: [number, number, number] = type === 'text' ? [1, 1, 3] : [10, 10, 10];
        
        let geom: THREE.BufferGeometry | undefined = undefined;
        // Generate placeholder geometries locally
        if (type === 'box') {
            geom = new THREE.BoxGeometry(1, 1, 1);
        } else if (type === 'cylinder') {
            geom = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
            geom.rotateX(Math.PI / 2); // align Z as height
        } else if (type === 'sphere') {
            geom = new THREE.SphereGeometry(0.5, 32, 32);
        } else if (type === 'torus') {
            geom = new THREE.TorusGeometry(0.5, 0.15, 16, 64);
        }

        const newObj: CADObject = {
            id,
            type,
            position: [0, 0, scale[2] / 2],
            rotation: [0, 0, 0],
            scale,
            color: VOXEL_COLORS[Math.floor(Math.random() * VOXEL_COLORS.length)],
            isHole: false,
            text: textStr || '',
            geometry: geom,
            name: `${type.toUpperCase()} ${cadObjects.length + 1}`
        };

        setCadObjects([...cadObjects, newObj]);
        setSelectedObjectId(id);
    };

    const handleObjectChange = (id: string, field: keyof CADObject, value: any) => {
        setCadObjects(cadObjects.map(obj => {
            if (obj.id === id) {
                return { ...obj, [field]: value };
            }
            return obj;
        }));
    };

    const handleDeleteObject = (id: string) => {
        setCadObjects(cadObjects.filter(obj => obj.id !== id));
        if (selectedObjectId === id) setSelectedObjectId(null);
    };

    const handleDuplicateObject = (id: string) => {
        const target = cadObjects.find(obj => obj.id === id);
        if (!target) return;
        const newObj: CADObject = {
            ...target,
            id: `${target.type}_${Date.now()}`,
            position: [target.position[0] + 5, target.position[1] + 5, target.position[2]],
            name: `${target.name} (copia)`
        };
        setCadObjects([...cadObjects, newObj]);
        setSelectedObjectId(newObj.id);
    };

    // ==========================================
    // SLICING PLANE MESH CUTTER ALGORITHM (WATERTIGHT CAPS)
    // ==========================================
    const executeMeshCut = () => {
        if (!uploadedGeom) return;

        setIsProcessingImage(true); // show loader
        setTimeout(() => {
            // Slicing height H
            const H = sliceZHeight;

            // Get non-indexed geometry
            const geom = uploadedGeom.index ? uploadedGeom.toNonIndexed() : uploadedGeom.clone();
            const pos = geom.attributes.position;
            if (!pos) {
                geom.dispose();
                setIsProcessingImage(false);
                return;
            }

            const count = pos.count;
            const topVertices: number[] = [];
            const botVertices: number[] = [];
            
            // To collect segments at Z = H for the closing caps
            const cutSegments: { p1: THREE.Vector3; p2: THREE.Vector3 }[] = [];

            const vA = new THREE.Vector3();
            const vB = new THREE.Vector3();
            const vC = new THREE.Vector3();

            for (let i = 0; i < count; i += 3) {
                vA.set(pos.getX(i), pos.getY(i), pos.getZ(i));
                vB.set(pos.getX(i+1), pos.getY(i+1), pos.getZ(i+1));
                vC.set(pos.getX(i+2), pos.getY(i+2), pos.getZ(i+2));

                const sA = vA.z >= H ? 1 : -1;
                const sB = vB.z >= H ? 1 : -1;
                const sC = vC.z >= H ? 1 : -1;

                if (sA === 1 && sB === 1 && sC === 1) {
                    // Fully above
                    topVertices.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
                } else if (sA === -1 && sB === -1 && sC === -1) {
                    // Fully below
                    botVertices.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
                } else {
                    // Triangle intersects the plane! Split it.
                    // Identify lone vertex and two other vertices
                    let vLone: THREE.Vector3, v1: THREE.Vector3, v2: THREE.Vector3;
                    let sLone: number;

                    if (sA !== sB && sA !== sC) {
                        vLone = vA; v1 = vB; v2 = vC; sLone = sA;
                    } else if (sB !== sA && sB !== sC) {
                        vLone = vB; v1 = vC; v2 = vA; sLone = sB;
                    } else {
                        vLone = vC; v1 = vA; v2 = vB; sLone = sC;
                    }

                    // Intersection points:
                    const t1 = (H - vLone.z) / (v1.z - vLone.z);
                    const i1 = new THREE.Vector3().lerpVectors(vLone, v1, t1);

                    const t2 = (H - vLone.z) / (v2.z - vLone.z);
                    const i2 = new THREE.Vector3().lerpVectors(vLone, v2, t2);

                    // Add segment for cap capping
                    cutSegments.push({ p1: i1.clone(), p2: i2.clone() });

                    if (sLone === 1) {
                        // 1 Triangle above (vLone, i1, i2)
                        topVertices.push(vLone.x, vLone.y, vLone.z, i1.x, i1.y, i1.z, i2.x, i2.y, i2.z);
                        // 2 Triangles below (v1, v2, i2) and (v1, i2, i1)
                        botVertices.push(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, i2.x, i2.y, i2.z);
                        botVertices.push(v1.x, v1.y, v1.z, i2.x, i2.y, i2.z, i1.x, i1.y, i1.z);
                    } else {
                        // 1 Triangle below (vLone, i1, i2)
                        botVertices.push(vLone.x, vLone.y, vLone.z, i1.x, i1.y, i1.z, i2.x, i2.y, i2.z);
                        // 2 Triangles above (v1, v2, i2) and (v1, i2, i1)
                        topVertices.push(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z, i2.x, i2.y, i2.z);
                        topVertices.push(v1.x, v1.y, v1.z, i2.x, i2.y, i2.z, i1.x, i1.y, i1.z);
                    }
                }
            }

            // Create closing caps at Z = H using centroid triangulation
            if (cutSegments.length > 0) {
                const centroid = new THREE.Vector3(0, 0, H);
                cutSegments.forEach(s => {
                    centroid.x += s.p1.x + s.p2.x;
                    centroid.y += s.p1.y + s.p2.y;
                });
                centroid.x /= (cutSegments.length * 2);
                centroid.y /= (cutSegments.length * 2);

                cutSegments.forEach(s => {
                    const d1 = new THREE.Vector3().subVectors(s.p2, s.p1);
                    const dC = new THREE.Vector3().subVectors(centroid, s.p1);
                    const crossZ = d1.x * dC.y - d1.y * dC.x;

                    if (crossZ > 0) {
                        // Facing UP (Normal +Z) -> Bottom cap
                        botVertices.push(s.p1.x, s.p1.y, H, s.p2.x, s.p2.y, H, centroid.x, centroid.y, H);
                        // Facing DOWN (Normal -Z) -> Top cap
                        topVertices.push(s.p2.x, s.p2.y, H, s.p1.x, s.p1.y, H, centroid.x, centroid.y, H);
                    } else {
                        // Facing UP (Normal +Z) -> Bottom cap
                        botVertices.push(s.p2.x, s.p2.y, H, s.p1.x, s.p1.y, H, centroid.x, centroid.y, H);
                        // Facing DOWN (Normal -Z) -> Top cap
                        topVertices.push(s.p1.x, s.p1.y, H, s.p2.x, s.p2.y, H, centroid.x, centroid.y, H);
                    }
                });
            }

            // Create final geometries
            const topGeom = new THREE.BufferGeometry();
            topGeom.setAttribute('position', new THREE.Float32BufferAttribute(topVertices, 3));
            topGeom.computeVertexNormals();

            const botGeom = new THREE.BufferGeometry();
            botGeom.setAttribute('position', new THREE.Float32BufferAttribute(botVertices, 3));
            botGeom.computeVertexNormals();

            // Add sliced parts to CAD workspace
            const partId = Date.now();
            const topObj: CADObject = {
                id: `sliced_top_${partId}`,
                type: 'imageMesh',
                position: [0, 0, 10], // offset top part slightly
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                color: '#8300E9',
                isHole: false,
                geometry: topGeom,
                name: `${uploadedName}_Superior`
            };

            const botObj: CADObject = {
                id: `sliced_bot_${partId}`,
                type: 'imageMesh',
                position: [0, 0, 0],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                color: '#00D2FF',
                isHole: false,
                geometry: botGeom,
                name: `${uploadedName}_Inferior`
            };

            setCadObjects([...cadObjects, topObj, botObj]);
            geom.dispose();
            setUploadedGeom(null);
            setUploadedFile(null);
            setIsProcessingImage(false);
            setActiveTab('cad');
            alert("¡Modelo cortado correctamente y añadido al Ensamblador CAD!");
        }, 100);
    };

    // ==========================================
    // IA GEOMETRY CUT SUGGESTER
    // ==========================================
    const runAIGeometryAnalysis = (geometry: THREE.BufferGeometry) => {
        setIsAiAnalyzing(true);
        setTimeout(() => {
            const pos = geometry.attributes.position;
            if (!pos) {
                setIsAiAnalyzing(false);
                return;
            }

            // Calculate bounding box along Z
            geometry.computeBoundingBox();
            const bbox = geometry.boundingBox;
            if (!bbox) {
                setIsAiAnalyzing(false);
                return;
            }

            const minZ = bbox.min.z;
            const maxZ = bbox.max.z;
            const height = maxZ - minZ;

            // Simple vertex-density analysis along 40 vertical bins
            const bins = 40;
            const histogram = Array(bins).fill(0);
            const zValues = Array.from({ length: pos.count }, (_, i) => pos.getZ(i));

            zValues.forEach(z => {
                const binIdx = Math.min(bins - 1, Math.floor(((z - minZ) / height) * bins));
                if (binIdx >= 0 && binIdx < bins) {
                    histogram[binIdx]++;
                }
            });

            // Find local minima (points with low vertex count/cross-section)
            const suggestions: any[] = [];
            for (let i = 5; i < bins - 5; i++) {
                if (histogram[i] < histogram[i - 1] && histogram[i] < histogram[i + 1] &&
                    histogram[i] < histogram[i - 2] && histogram[i] < histogram[i + 2]) {
                    
                    const sliceHeight = minZ + (i / bins) * height;
                    suggestions.push({
                        height: parseFloat(sliceHeight.toFixed(2)),
                        type: i > 25 ? 'neck' : 'mid',
                        description: i > 25 ? `Posible unión de Cabeza / Cuello` : `Unión de Extremidades / Mitad`
                    });
                }
            }

            // Add standard base adhesion suggestion near Z=0
            suggestions.push({
                height: parseFloat((minZ + height * 0.1).toFixed(2)),
                type: 'base',
                description: 'Corte de Base para adherencia estable'
            });

            setAiSuggestions(suggestions.slice(0, 4));
            setIsAiAnalyzing(false);
        }, 800);
    };

    // ==========================================
    // CAD ASSEMBLY VOXELIZATION (BOOLEAN PERFECT)
    // ==========================================
    const voxelizeAssembly = () => {
        if (cadObjects.length === 0) return;
        setIsProcessingImage(true);

        setTimeout(() => {
            const grid: Map<string, string> = new Map();
            const size = 32; // voxelize on a 32x32x32 grid
            const boxSize = 1.5;
            const offsetVal = (size * boxSize) / 2;

            // Generate bounding boxes and matrices for solids and holes
            const meshes = cadObjects.map(obj => {
                let geom = obj.geometry;
                if (!geom) return null;

                const matrix = new THREE.Matrix4().compose(
                    new THREE.Vector3(...obj.position),
                    new THREE.Quaternion().setFromEuler(new THREE.Euler(
                        obj.rotation[0] * Math.PI / 180,
                        obj.rotation[1] * Math.PI / 180,
                        obj.rotation[2] * Math.PI / 180
                    )),
                    new THREE.Vector3(...obj.scale)
                );

                // Create a raycaster target mesh
                const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial());
                mesh.applyMatrix4(matrix);
                mesh.updateMatrixWorld();
                return { mesh, isHole: obj.isHole, color: obj.color };
            }).filter(Boolean);

            const ray = new THREE.Raycaster();
            const dir = new THREE.Vector3(0, 0, 1);
            const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

            // Check voxel intersection
            for (let x = 0; x < size; x++) {
                for (let y = 0; y < size; y++) {
                    const px = x * boxSize - offsetVal + boxSize/2;
                    const py = y * boxSize - offsetVal + boxSize/2;

                    // Shoot a ray along Z through the centers
                    const startPos = new THREE.Vector3(px, py, -100);
                    ray.set(startPos, dir);

                    meshes.forEach(m => {
                        if (!m) return;
                        const intersects = ray.intersectObject(m.mesh);
                        
                        // If ray enters and leaves the mesh, Z values inside are solid
                        if (intersects.length >= 2) {
                            const zMin = intersects[0].point.z;
                            const zMax = intersects[1].point.z;

                            for (let z = 0; z < size; z++) {
                                const pz = z * boxSize;
                                if (pz >= zMin && pz <= zMax) {
                                    if (m.isHole) {
                                        grid.delete(key(x, y, z)); // subtract
                                    } else {
                                        grid.set(key(x, y, z), m.color); // union
                                    }
                                }
                            }
                        }
                    });
                }
            }

            setVoxels(grid);
            setVoxelGridSize(size);
            setIsProcessingImage(false);
            setActiveTab('voxel');
            alert("¡Ensamblaje CAD convertido a Vóxeles con operaciones booleanas aplicadas!");
        }, 100);
    };

    // ==========================================
    // HANDLERS AND COMPONENT LIFECYCLE
    // ==========================================
    const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        setImageUrl(url);
        extractColorsAndBuildMesh(url);
    };

    const handleSliceModelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setUploadedFile(file);
        setUploadedName(file.name.split('.')[0]);

        const url = URL.createObjectURL(file);
        const ext = file.name.split('.').pop()?.toLowerCase();

        let loader: any;
        if (ext === 'stl') loader = new STLLoader();
        else if (ext === 'obj') loader = new OBJLoader();
        else if (ext === 'fbx') loader = new FBXLoader();

        if (loader) {
            setIsProcessingImage(true);
            loader.load(url, (result: any) => {
                let geometry: THREE.BufferGeometry;
                if (result.isGroup || result.isObject3D) {
                    // Extract first mesh geometry from group
                    let mesh: THREE.Mesh | null = null;
                    result.traverse((child: any) => {
                        if (child.isMesh) mesh = child;
                    });
                    geometry = mesh ? (mesh as THREE.Mesh).geometry.clone() : new THREE.BufferGeometry();
                } else {
                    geometry = result;
                }
                
                geometry.center();
                geometry.computeBoundingBox();
                
                setUploadedGeom(geometry);
                setSliceZHeight(0); // center plane
                setIsProcessingImage(false);
                runAIGeometryAnalysis(geometry);
            });
        }
    };

    // Trigger image processing refresh
    const handleRefreshImageMesh = () => {
        if (imageUrl) extractColorsAndBuildMesh(imageUrl);
    };

    // Trigger exports
    const triggerFileExport = (format: 'stl' | 'obj' | 'fbx' | '3mf') => {
        // Collect all meshes in CAD objects
        const items: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; isHole?: boolean; name?: string }[] = [];

        cadObjects.forEach(obj => {
            let geom = obj.geometry;
            if (!geom && obj.type === 'text') {
                // If it is 3D Text, it will render on canvas, we fallback to a simple BoxGeometry for export placeholder
                geom = new THREE.BoxGeometry(1, 1, 1);
            }
            if (geom) {
                const matrix = new THREE.Matrix4().compose(
                    new THREE.Vector3(...obj.position),
                    new THREE.Quaternion().setFromEuler(new THREE.Euler(
                        obj.rotation[0] * Math.PI / 180,
                        obj.rotation[1] * Math.PI / 180,
                        obj.rotation[2] * Math.PI / 180
                    )),
                    new THREE.Vector3(...obj.scale)
                );
                items.push({ geometry: geom, matrix, isHole: obj.isHole, name: obj.name });
            }
        });

        let blob: Blob | null = null;
        let filename = `wds3d_model_${Date.now()}`;

        if (format === 'stl') {
            blob = exportToSTLBinary(items);
            filename += '.stl';
        } else if (format === 'obj') {
            blob = exportToOBJ(items);
            filename += '.obj';
        } else if (format === 'fbx') {
            blob = exportToFBX(items);
            filename += '.fbx';
        } else if (format === '3mf') {
            blob = exportTo3MF(items);
            filename += '.3mf';
        }

        if (blob) {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = filename;
            link.click();
        }
    };

    // Project state exporter (JSON format)
    const exportProjectJSON = () => {
        const data = {
            cadObjects: cadObjects.map(obj => ({
                id: obj.id,
                type: obj.type,
                position: obj.position,
                rotation: obj.rotation,
                scale: obj.scale,
                color: obj.color,
                isHole: obj.isHole,
                text: obj.text
            })),
            voxels: Array.from(voxels.entries()),
            voxelGridSize,
            imageSettings: {
                imageRes,
                maxColors,
                baseShape,
                baseThickness,
                basePadding,
                baseColor,
                ringPos,
                ringOuterDia,
                ringInnerDia,
                ringThickness,
                imageUrl,
                detectedColors
            }
        };

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `wds3d_project_${Date.now()}.wds3d`;
        link.click();
    };

    const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target?.result as string);
                if (data.cadObjects) setCadObjects(data.cadObjects);
                if (data.voxelGridSize) setVoxelGridSize(data.voxelGridSize);
                if (data.voxels) setVoxels(new Map(data.voxels));
                if (data.imageSettings) {
                    const img = data.imageSettings;
                    setImageRes(img.imageRes || 64);
                    setMaxColors(img.maxColors || 5);
                    setBaseShape(img.baseShape || 'silhouette');
                    setBaseThickness(img.baseThickness || 2.0);
                    setBasePadding(img.basePadding || 3.0);
                    setBaseColor(img.baseColor || '#27272a');
                    setRingPos(img.ringPos || 'north');
                    setRingOuterDia(img.ringOuterDia || 12);
                    setRingInnerDia(img.ringInnerDia || 7);
                    setRingThickness(img.ringThickness || 3);
                    setImageUrl(img.imageUrl || null);
                    setDetectedColors(img.detectedColors || []);
                }
                alert(t.exports.loadSuccess);
            } catch (err) {
                alert("Error al parsear el archivo JSON.");
            }
        };
        reader.readAsText(file);
    };

    // ==========================================
    // 3D VIEWER WORKSPACE RENDER COMPONENT
    // ==========================================
    const renderThreeWorkspace = useMemo(() => {
        return (
            <Canvas camera={{ position: [40, 40, 60], fov: 45 }} shadows dpr={[1, 2]}>
                <ambientLight intensity={0.5} />
                <pointLight position={[100, 100, 100]} intensity={0.8} castShadow />
                <directionalLight position={[-50, 50, -50]} intensity={0.4} />

                {/* Grid Floor */}
                <gridHelper args={[100, 100, '#8300E9', '#27272a']} position={[0, 0, 0]} rotation={[Math.PI/2, 0, 0]} />
                <axesHelper args={[20]} />

                {/* Extruded Image Preview (Tab 1) */}
                {activeTab === 'image' && imageMeshGeom && (
                    <mesh geometry={imageMeshGeom} castShadow receiveShadow>
                        <meshStandardMaterial vertexColors roughness={0.4} metalness={0.2} side={THREE.DoubleSide} />
                    </mesh>
                )}

                {/* Voxel Editor Rendering (Tab 2) */}
                {activeTab === 'voxel' && voxelMeshGeom && (
                    <mesh geometry={voxelMeshGeom} castShadow receiveShadow>
                        <meshStandardMaterial vertexColors roughness={0.6} metalness={0.1} />
                    </mesh>
                )}

                {/* CAD Assembly Rendering (Tab 3) */}
                {activeTab === 'cad' && cadObjects.map((obj) => {
                    const isSelected = obj.id === selectedObjectId;
                    const scaleVec = new THREE.Vector3(...obj.scale);

                    return (
                        <group 
                            key={obj.id} 
                            position={obj.position}
                            rotation={[
                                obj.rotation[0] * Math.PI / 180,
                                obj.rotation[1] * Math.PI / 180,
                                obj.rotation[2] * Math.PI / 180
                            ]}
                            onClick={(e) => {
                                e.stopPropagation();
                                setSelectedObjectId(obj.id);
                            }}
                        >
                            {/* Render Object Mesh */}
                            {obj.geometry ? (
                                <mesh geometry={obj.geometry} castShadow receiveShadow>
                                    {obj.isHole ? (
                                        <meshStandardMaterial 
                                            color="#ff4d4d" 
                                            transparent 
                                            opacity={0.4} 
                                            wireframe 
                                        />
                                    ) : obj.type === 'voxelMesh' || obj.type === 'imageMesh' ? (
                                        <meshStandardMaterial 
                                            vertexColors 
                                            roughness={0.5} 
                                            metalness={0.2} 
                                        />
                                    ) : (
                                        <meshStandardMaterial 
                                            color={obj.color} 
                                            roughness={0.4} 
                                            metalness={0.3} 
                                        />
                                    )}
                                </mesh>
                            ) : obj.type === 'text' ? (
                                <mesh castShadow>
                                    <boxGeometry args={[1, 1, 1]} />
                                    <meshStandardMaterial color={obj.color} />
                                    <Html center distanceFactor={25}>
                                        <span className="bg-black/80 px-2 py-0.5 rounded text-[10px] text-glow border border-primary/40 font-mono font-bold whitespace-nowrap">
                                            {obj.text || "TEXTO 3D"}
                                        </span>
                                    </Html>
                                </mesh>
                            ) : null}

                            {/* Measurement overlays in Millimeters */}
                            {isSelected && (
                                <group>
                                    {/* Bounding box outline */}
                                    <boxHelper args={[new THREE.Mesh(obj.geometry || new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), '#00D2FF']} />
                                    
                                    {/* Labels for sizes */}
                                    <Html position={[0, 0, scaleVec.z / 2 + 3]} center>
                                        <div className="bg-zinc-950/90 text-cyan-400 border border-cyan-500/30 text-[9px] px-1.5 py-0.5 rounded font-mono shadow-md font-bold whitespace-nowrap flex items-center gap-1">
                                            <span>Z:</span>
                                            <span>{(scaleVec.z).toFixed(1)} mm</span>
                                        </div>
                                    </Html>
                                    <Html position={[scaleVec.x / 2 + 3, 0, 0]} center>
                                        <div className="bg-zinc-950/90 text-cyan-400 border border-cyan-500/30 text-[9px] px-1.5 py-0.5 rounded font-mono shadow-md font-bold whitespace-nowrap flex items-center gap-1">
                                            <span>X:</span>
                                            <span>{(scaleVec.x).toFixed(1)} mm</span>
                                        </div>
                                    </Html>
                                    <Html position={[0, -scaleVec.y / 2 - 3, 0]} center>
                                        <div className="bg-zinc-950/90 text-cyan-400 border border-cyan-500/30 text-[9px] px-1.5 py-0.5 rounded font-mono shadow-md font-bold whitespace-nowrap flex items-center gap-1">
                                            <span>Y:</span>
                                            <span>{(scaleVec.y).toFixed(1)} mm</span>
                                        </div>
                                    </Html>
                                </group>
                            )}
                        </group>
                    );
                })}

                {/* Slicing plane viewer (Tab 4) */}
                {activeTab === 'slice' && uploadedGeom && (
                    <group>
                        {/* Render uploaded object */}
                        <mesh geometry={uploadedGeom} castShadow receiveShadow>
                            <meshStandardMaterial color="#808080" roughness={0.5} metalness={0.2} />
                        </mesh>

                        {/* Translucent cutting plane */}
                        <mesh position={[0, 0, sliceZHeight]} rotation={[Math.PI / 2, 0, 0]}>
                            <planeGeometry args={[60, 60]} />
                            <meshStandardMaterial 
                                color="#ff0055" 
                                transparent 
                                opacity={0.3} 
                                side={THREE.DoubleSide} 
                                depthWrite={false}
                            />
                        </mesh>

                        {/* Interactive slicing plane height handle */}
                        <Html position={[32, 0, sliceZHeight]} center>
                            <div className="bg-pink-600 text-white font-mono text-[9px] font-bold px-2 py-0.5 rounded shadow-lg border border-white/20 whitespace-nowrap">
                                CORTE Z = {sliceZHeight.toFixed(1)} mm
                            </div>
                        </Html>
                    </group>
                )}

                <OrbitControls makeDefault />
            </Canvas>
        );
    }, [activeTab, imageMeshGeom, voxelMeshGeom, cadObjects, selectedObjectId, uploadedGeom, sliceZHeight]);

    // ==========================================
    // REACT INTERFACE LAYOUT & RENDER
    // ==========================================
    return (
        <div className="min-h-screen bg-background text-text flex flex-col md:h-screen md:overflow-hidden pt-16">
            {/* Header Area */}
            <header className="glass px-4 py-3 flex items-center justify-between border-b border-white/10 z-40 shrink-0">
                <div className="flex items-center space-x-3">
                    <div className="bg-primary/20 w-9 h-9 rounded-lg border border-primary/40 flex items-center justify-center font-bold text-lg text-primary text-glow">
                        W
                    </div>
                    <div>
                        <h1 className="text-md font-bold tracking-tight bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent flex items-center gap-2">
                            {t.title}
                            <span className="text-[10px] font-mono bg-secondary/10 border border-secondary/30 text-secondary px-1.5 py-0.5 rounded-full uppercase font-bold">
                                Premium
                            </span>
                        </h1>
                        <p className="text-[10px] text-muted hidden sm:block">{t.subtitle}</p>
                    </div>
                </div>

                {/* Exporter Buttons */}
                <div className="flex items-center space-x-2">
                    {/* Project JSON Save/Load */}
                    <button 
                        onClick={handleSaveDraft}
                        className="bg-surfaceHighlight hover:bg-zinc-800 p-2 rounded-lg text-muted hover:text-white border border-white/5 transition-all text-xs flex items-center gap-1"
                        title={t.exports.saveLocal}
                    >
                        <Save size={14} />
                        <span className="hidden lg:inline">{t.exports.saveLocal}</span>
                    </button>
                    <button 
                        onClick={handleLoadDraft}
                        className="bg-surfaceHighlight hover:bg-zinc-800 p-2 rounded-lg text-muted hover:text-white border border-white/5 transition-all text-xs flex items-center gap-1"
                        title={t.exports.loadLocal}
                    >
                        <FolderOpen size={14} />
                        <span className="hidden lg:inline">{t.exports.loadLocal}</span>
                    </button>

                    <span className="w-[1px] h-6 bg-white/10 mx-1"></span>

                    {/* Exporter Dropdown */}
                    <div className="relative group">
                        <button className="bg-primary hover:bg-primary/90 text-white font-bold px-3 py-2 rounded-lg text-xs flex items-center gap-1.5 transition-colors shadow-[0_0_15px_rgba(131,0,233,0.3)]">
                            <Download size={14} />
                            <span>Exportar</span>
                            <ChevronDown size={12} />
                        </button>
                        <div className="absolute right-0 mt-1 w-44 bg-surface border border-white/10 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all transform origin-top-right z-50">
                            <div className="py-1">
                                <button onClick={() => triggerFileExport('stl')} className="w-full text-left px-4 py-2 text-xs text-gray-200 hover:bg-white/5 hover:text-white font-mono flex items-center justify-between">
                                    <span>.STL (Impresión)</span>
                                    <span className="text-[9px] bg-accent/20 text-accent px-1 rounded font-sans uppercase">Bin</span>
                                </button>
                                <button onClick={() => triggerFileExport('obj')} className="w-full text-left px-4 py-2 text-xs text-gray-200 hover:bg-white/5 hover:text-white font-mono">
                                    .OBJ (Modelado)
                                </button>
                                <button onClick={() => triggerFileExport('fbx')} className="w-full text-left px-4 py-2 text-xs text-gray-200 hover:bg-white/5 hover:text-white font-mono">
                                    .FBX (Autodesk)
                                </button>
                                <button onClick={() => triggerFileExport('3mf')} className="w-full text-left px-4 py-2 text-xs text-gray-200 hover:bg-white/5 hover:text-white font-mono">
                                    .3MF (Bambu/Cura)
                                </button>
                                <hr className="border-white/5 my-1" />
                                <button onClick={exportProjectJSON} className="w-full text-left px-4 py-2 text-xs text-primary hover:bg-white/5 font-bold">
                                    {t.exports.project}
                                </button>
                                <label className="w-full text-left px-4 py-2 text-xs text-secondary hover:bg-white/5 cursor-pointer block font-bold">
                                    Subir .wds3d
                                    <input type="file" accept=".wds3d" onChange={handleImportJSON} className="hidden" />
                                </label>
                            </div>
                        </div>
                    </div>
                </div>
            </header>

            {/* Bottom Tabs for Android / Side panels for Desktop */}
            <div className="flex-1 flex flex-col md:flex-row md:overflow-hidden relative">
                {/* 3D CANVAS VIEWPORT */}
                <div className="flex-1 h-[45vh] md:h-full relative bg-zinc-950 border-b md:border-b-0 md:border-r border-white/10">
                    {renderThreeWorkspace}

                    {/* Canvas overlays */}
                    <div className="absolute top-4 left-4 z-10 flex flex-col gap-2">
                        {/* Tab Switcher Panel */}
                        <div className="bg-zinc-900/90 backdrop-blur-md p-1 rounded-xl border border-white/10 flex space-x-1 shadow-lg">
                            {(['image', 'voxel', 'cad', 'slice'] as const).map(tab => (
                                <button
                                    key={tab}
                                    onClick={() => setActiveTab(tab)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                                        activeTab === tab 
                                        ? 'bg-primary text-white shadow-md' 
                                        : 'text-gray-400 hover:text-white'
                                    }`}
                                >
                                    {t.tabs[tab]}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Controls tips floating */}
                    <div className="absolute bottom-4 right-4 bg-black/85 border border-white/5 px-3 py-1.5 rounded-lg font-mono text-[9px] text-muted pointer-events-none flex flex-col gap-0.5">
                        <span>Arrastrar: Rotar cámara</span>
                        <span>Ctrl+Arrastrar: Desplazar</span>
                        <span>Scroll: Zoom</span>
                    </div>

                    {/* Processing Loader Overlay */}
                    {isProcessingImage && (
                        <div className="absolute inset-0 bg-black/70 flex items-center justify-center z-50">
                            <div className="bg-surface border border-white/10 p-6 rounded-2xl flex flex-col items-center gap-4 max-w-xs shadow-2xl">
                                <RefreshCw className="animate-spin text-primary w-8 h-8" />
                                <span className="text-xs font-bold font-mono">Procesando geometría...</span>
                            </div>
                        </div>
                    )}
                </div>

                {/* PROPERTIES SIDEBAR / BOTTOM DRAWER */}
                <div className="w-full md:w-[420px] bg-surface flex flex-col md:h-full border-t md:border-t-0 border-white/10 overflow-y-auto shrink-0">
                    
                    {/* TAB 1: IMAGE TO KEYCHAIN PANEL */}
                    {activeTab === 'image' && (
                        <div className="p-6 space-y-6">
                            <h2 className="text-sm font-bold uppercase tracking-wider text-glow text-primary flex items-center gap-2">
                                <Layers size={16} />
                                {t.imageMode.title}
                            </h2>

                            {/* Image Uploader */}
                            <div 
                                onClick={() => fileInputRef.current?.click()}
                                className="border border-dashed border-white/15 hover:border-primary/50 bg-black/20 hover:bg-black/40 rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 group"
                            >
                                <input 
                                    type="file" 
                                    ref={fileInputRef} 
                                    accept="image/*" 
                                    className="hidden" 
                                    onChange={handleImageUpload} 
                                />
                                {imageUrl ? (
                                    <div className="relative w-20 h-20 rounded-lg overflow-hidden border border-white/15">
                                        <img src={imageUrl} className="w-full h-full object-contain" alt="Upload preview" />
                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                            <Upload size={16} className="text-white" />
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div className="bg-primary/10 p-3 rounded-xl text-primary group-hover:scale-110 transition-transform">
                                            <Upload size={24} />
                                        </div>
                                        <p className="text-xs text-muted leading-relaxed px-4">{t.imageMode.dragDrop}</p>
                                    </>
                                )}
                            </div>

                            {imageUrl && (
                                <div className="space-y-5 animate-in fade-in duration-300">
                                    {/* Quantization configurations */}
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-[10px] text-muted font-bold block mb-1.5">{t.imageMode.res}</label>
                                            <select 
                                                value={imageRes} 
                                                onChange={e => {
                                                    setImageRes(Number(e.target.value));
                                                    setIsProcessingImage(true);
                                                }}
                                                className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none"
                                            >
                                                <option value={32}>32 x 32 (Rápido)</option>
                                                <option value={64}>64 x 64 (Recomendado)</option>
                                                <option value= {128}>128 x 128 (Detalle)</option>
                                            </select>
                                        </div>

                                        <div>
                                            <label className="text-[10px] text-muted font-bold block mb-1.5">{t.imageMode.maxColors}</label>
                                            <select 
                                                value={maxColors} 
                                                onChange={e => {
                                                    setMaxColors(Number(e.target.value));
                                                    setIsProcessingImage(true);
                                                }}
                                                className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs focus:border-primary focus:outline-none"
                                            >
                                                {[2,3,4,5,6,7,8].map(n => <option key={n} value={n}>{n} Colores</option>)}
                                            </select>
                                        </div>
                                    </div>

                                    {/* Colors list heights table */}
                                    <div className="space-y-2">
                                        <label className="text-[10px] text-muted font-bold block">{t.imageMode.colorsFound}</label>
                                        <div className="bg-zinc-900/60 rounded-xl border border-white/10 overflow-hidden divide-y divide-white/5">
                                            {detectedColors.map((item, idx) => (
                                                <div key={idx} className="p-3 flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-2">
                                                        <input 
                                                            type="checkbox" 
                                                            checked={item.enabled} 
                                                            onChange={e => {
                                                                const updated = [...detectedColors];
                                                                updated[idx].enabled = e.target.checked;
                                                                setDetectedColors(updated);
                                                            }}
                                                            className="rounded border-zinc-700 bg-zinc-900 text-primary focus:ring-primary"
                                                        />
                                                        <div className="w-5 h-5 rounded border border-white/20 shadow" style={{ backgroundColor: item.color }} />
                                                        <span className="text-[11px] font-mono text-zinc-300">{item.color.toUpperCase()}</span>
                                                    </div>
                                                    
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[10px] text-muted">H:</span>
                                                        <input 
                                                            type="number" 
                                                            step="0.5" 
                                                            min="0" 
                                                            max="10" 
                                                            value={item.height} 
                                                            onChange={e => {
                                                                const updated = [...detectedColors];
                                                                updated[idx].height = Number(e.target.value);
                                                                setDetectedColors(updated);
                                                            }}
                                                            className="w-14 bg-zinc-900 border border-white/10 rounded px-1.5 py-1 text-xs font-mono text-center text-secondary focus:outline-none"
                                                        />
                                                        <span className="text-[10px] text-muted">mm</span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Base plate configurations */}
                                    <div className="space-y-3 pt-3 border-t border-white/5">
                                        <h3 className="text-xs font-bold text-zinc-200">{t.imageMode.basePlate}</h3>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="text-[9px] text-muted font-bold block mb-1">Forma</label>
                                                <select 
                                                    value={baseShape} 
                                                    onChange={e => setBaseShape(e.target.value as any)}
                                                    className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1.5 text-xs"
                                                >
                                                    <option value="none">{t.imageMode.baseNone}</option>
                                                    <option value="silhouette">{t.imageMode.baseSilhouette}</option>
                                                    <option value="rect">{t.imageMode.baseRect}</option>
                                                    <option value="circle">{t.imageMode.baseCircle}</option>
                                                    <option value="rounded">{t.imageMode.baseRounded}</option>
                                                </select>
                                            </div>
                                            {baseShape !== 'none' && (
                                                <>
                                                    <div>
                                                        <label className="text-[9px] text-muted font-bold block mb-1">{t.imageMode.thickness}</label>
                                                        <input 
                                                            type="number" 
                                                            step="0.5" 
                                                            value={baseThickness} 
                                                            onChange={e => setBaseThickness(Number(e.target.value))}
                                                            className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-xs font-mono text-center text-cyan-400"
                                                        />
                                                    </div>
                                                    {baseShape === 'silhouette' && (
                                                        <div className="col-span-2">
                                                            <label className="text-[9px] text-muted font-bold block mb-1">{t.imageMode.padding}</label>
                                                            <input 
                                                                type="range" 
                                                                min="1" 
                                                                max="8" 
                                                                step="0.5" 
                                                                value={basePadding} 
                                                                onChange={e => setBasePadding(Number(e.target.value))}
                                                                className="w-full accent-primary" 
                                                            />
                                                            <div className="text-right text-[10px] text-muted mt-0.5 font-mono">{basePadding} mm</div>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {/* Ring configurations */}
                                    <div className="space-y-3 pt-3 border-t border-white/5">
                                        <h3 className="text-xs font-bold text-zinc-200">{t.imageMode.loopTitle}</h3>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label className="text-[9px] text-muted font-bold block mb-1">{t.imageMode.loopPos}</label>
                                                <select 
                                                    value={ringPos} 
                                                    onChange={e => setRingPos(e.target.value as any)}
                                                    className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1.5 text-xs"
                                                >
                                                    <option value="none">{t.imageMode.posNone}</option>
                                                    <option value="north">{t.imageMode.posNorth}</option>
                                                    <option value="south">{t.imageMode.posSouth}</option>
                                                    <option value="east">{t.imageMode.posEast}</option>
                                                    <option value="west">{t.imageMode.posWest}</option>
                                                </select>
                                            </div>
                                            {ringPos !== 'none' && (
                                                <>
                                                    <div>
                                                        <label className="text-[9px] text-muted font-bold block mb-1">Diám Exterior</label>
                                                        <input 
                                                            type="number" 
                                                            value={ringOuterDia} 
                                                            onChange={e => setRingOuterDia(Number(e.target.value))}
                                                            className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-xs font-mono text-center"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[9px] text-muted font-bold block mb-1">Agujero Int</label>
                                                        <input 
                                                            type="number" 
                                                            value={ringInnerDia} 
                                                            onChange={e => setRingInnerDia(Number(e.target.value))}
                                                            className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-xs font-mono text-center"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[9px] text-muted font-bold block mb-1">Grosor Aro</label>
                                                        <input 
                                                            type="number" 
                                                            value={ringThickness} 
                                                            onChange={e => setRingThickness(Number(e.target.value))}
                                                            className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-xs font-mono text-center text-secondary"
                                                        />
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {/* Action Buttons */}
                                    <div className="flex gap-2 pt-2">
                                        <button 
                                            onClick={handleRefreshImageMesh}
                                            className="flex-1 bg-zinc-900 hover:bg-zinc-800 border border-white/10 p-2.5 rounded-xl text-xs font-bold text-gray-200 transition-colors flex items-center justify-center gap-1.5 shadow"
                                        >
                                            <RefreshCw size={14} />
                                            <span>{t.imageMode.refresh}</span>
                                        </button>
                                        <button 
                                            onClick={addImageToCAD}
                                            className="flex-1 bg-gradient-to-r from-primary to-purple-600 hover:from-primary/90 text-white font-bold p-2.5 rounded-xl text-xs transition-all shadow flex items-center justify-center gap-1.5"
                                        >
                                            <Plus size={14} />
                                            <span>Añadir a CAD</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* TAB 2: VOXEL EDITOR PANEL */}
                    {activeTab === 'voxel' && (
                        <div className="p-6 space-y-6">
                            <div className="flex items-center justify-between">
                                <h2 className="text-sm font-bold uppercase tracking-wider text-glow text-primary flex items-center gap-2">
                                    <Palette size={16} />
                                    {t.voxelMode.title}
                                </h2>
                                <button 
                                    onClick={() => setVoxels(new Map())}
                                    className="text-[10px] text-red-400 hover:text-red-300 font-bold"
                                >
                                    {t.voxelMode.clearGrid}
                                </button>
                            </div>

                            <p className="text-[11px] text-muted leading-relaxed bg-zinc-900/40 border border-white/5 p-3 rounded-xl font-mono">
                                {t.voxelMode.voxelizeDesc}
                            </p>

                            {/* Voxel Grilla Size Selector */}
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="text-[10px] text-muted font-bold block mb-1">{t.voxelMode.gridSize}</label>
                                    <select 
                                        value={voxelGridSize} 
                                        onChange={e => {
                                            setVoxelGridSize(Number(e.target.value));
                                            setVoxels(new Map());
                                        }}
                                        className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                                    >
                                        <option value={8}>8 x 8 x 8</option>
                                        <option value={16}>16 x 16 x 16</option>
                                        <option value={32}>32 x 32 x 32</option>
                                    </select>
                                </div>

                                <div>
                                    <label className="text-[10px] text-muted font-bold block mb-1">{t.voxelMode.currentLayer}</label>
                                    <div className="flex items-center gap-1">
                                        <input 
                                            type="number" 
                                            min="0" 
                                            max={voxelGridSize - 1} 
                                            value={voxelActiveZ} 
                                            onChange={e => setVoxelActiveZ(Number(e.target.value))}
                                            className="w-full bg-zinc-900 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-center text-secondary font-mono"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Voxel tools */}
                            <div className="space-y-2">
                                <label className="text-[10px] text-muted font-bold block">Herramientas de Dibujo</label>
                                <div className="grid grid-cols-4 gap-2 bg-zinc-900/60 p-1.5 border border-white/10 rounded-xl">
                                    {(['draw', 'erase', 'paint', 'picker'] as const).map(tool => (
                                        <button
                                            key={tool}
                                            onClick={() => setVoxelTool(tool)}
                                            className={`p-2 rounded-lg text-center text-[10px] font-bold font-mono transition-all uppercase ${
                                                voxelTool === tool 
                                                ? 'bg-primary text-white' 
                                                : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                                            }`}
                                        >
                                            {tool === 'draw' && "Añadir"}
                                            {tool === 'erase' && "Borrar"}
                                            {tool === 'paint' && "Pintar"}
                                            {tool === 'picker' && "Gotero"}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Color Palette */}
                            <div className="space-y-2">
                                <div className="flex justify-between items-center">
                                    <label className="text-[10px] text-muted font-bold block">{t.voxelMode.colorPalette}</label>
                                    <input 
                                        type="color" 
                                        value={voxelColor} 
                                        onChange={e => setVoxelColor(e.target.value)}
                                        className="w-6 h-6 border-0 bg-transparent cursor-pointer rounded overflow-hidden" 
                                    />
                                </div>
                                <div className="grid grid-cols-5 gap-2 bg-zinc-900/30 p-2.5 border border-white/5 rounded-xl">
                                    {VOXEL_COLORS.map(c => (
                                        <button
                                            key={c}
                                            onClick={() => setVoxelColor(c)}
                                            className={`w-full h-8 rounded-lg border-2 transition-transform ${
                                                voxelColor === c ? 'border-secondary scale-110' : 'border-transparent'
                                            }`}
                                            style={{ backgroundColor: c }}
                                        />
                                    ))}
                                </div>
                            </div>

                            {/* Interactive Voxel Layer Editor Map */}
                            <div className="space-y-3 pt-3 border-t border-white/5">
                                <div className="flex justify-between items-center text-[10px] text-muted font-bold">
                                    <span>VISTA DE CAPA 2D (Rejilla Z={voxelActiveZ})</span>
                                    <span>Cuadrículas: {voxelGridSize}x{voxelGridSize}</span>
                                </div>
                                <div className="aspect-square bg-zinc-950/80 rounded-2xl border border-white/10 p-4 flex flex-col justify-between">
                                    <div className="grid gap-[1px]" style={{ gridTemplateColumns: `repeat(${voxelGridSize}, minmax(0, 1fr))` }}>
                                        {Array.from({ length: voxelGridSize }).map((_, y) => (
                                            Array.from({ length: voxelGridSize }).map((_, x) => {
                                                const hasVoxel = voxels.has(`${x},${y},${voxelActiveZ}`);
                                                const vCol = voxels.get(`${x},${y},${voxelActiveZ}`) || '#18181b';
                                                return (
                                                    <button
                                                        key={`${x},${y}`}
                                                        onClick={() => handleVoxelPaint(x, y, voxelActiveZ)}
                                                        className="aspect-square rounded-[2px] transition-all border border-black/20 hover:scale-105"
                                                        style={{ backgroundColor: vCol, opacity: hasVoxel ? 1 : 0.2 }}
                                                    />
                                                );
                                            })
                                        ))}
                                    </div>
                                    <div className="flex justify-between mt-2">
                                        <button 
                                            onClick={() => setVoxelActiveZ(Math.max(0, voxelActiveZ - 1))}
                                            className="p-1 bg-zinc-900 border border-white/10 rounded text-muted hover:text-white"
                                        >
                                            <Minus size={14} />
                                        </button>
                                        <span className="text-xs font-mono font-bold text-glow text-secondary">Capa {voxelActiveZ} / {voxelGridSize - 1}</span>
                                        <button 
                                            onClick={() => setVoxelActiveZ(Math.min(voxelGridSize - 1, voxelActiveZ + 1))}
                                            className="p-1 bg-zinc-900 border border-white/10 rounded text-muted hover:text-white"
                                        >
                                            <Plus size={14} />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Add to Assembly button */}
                            <button
                                onClick={addVoxelToCAD}
                                disabled={voxels.size === 0}
                                className="w-full bg-gradient-to-r from-primary to-purple-600 hover:from-primary/90 text-white font-bold p-3 rounded-xl text-xs transition-all shadow flex items-center justify-center gap-1.5"
                            >
                                <Plus size={14} />
                                <span>Añadir Vóxeles al CAD</span>
                            </button>
                        </div>
                    )}

                    {/* TAB 3: CAD ASSEMBLY PANEL */}
                    {activeTab === 'cad' && (
                        <div className="p-6 space-y-6">
                            <h2 className="text-sm font-bold uppercase tracking-wider text-glow text-primary flex items-center gap-2">
                                <BoxIcon size={16} />
                                {t.cadMode.title}
                            </h2>

                            {/* Shapes creators */}
                            <div className="space-y-2">
                                <label className="text-[10px] text-muted font-bold block">{t.cadMode.addShapes}</label>
                                <div className="grid grid-cols-3 gap-2">
                                    <button onClick={() => addCADShape('box')} className="bg-zinc-900 hover:bg-zinc-800 border border-white/10 p-2 rounded-lg text-[10px] font-bold text-zinc-300 hover:text-white transition-colors uppercase">
                                        + {t.cadMode.cube}
                                    </button>
                                    <button onClick={() => addCADShape('cylinder')} className="bg-zinc-900 hover:bg-zinc-800 border border-white/10 p-2 rounded-lg text-[10px] font-bold text-zinc-300 hover:text-white transition-colors uppercase">
                                        + {t.cadMode.cylinder}
                                    </button>
                                    <button onClick={() => addCADShape('sphere')} className="bg-zinc-900 hover:bg-zinc-800 border border-white/10 p-2 rounded-lg text-[10px] font-bold text-zinc-300 hover:text-white transition-colors uppercase">
                                        + {t.cadMode.sphere}
                                    </button>
                                    <button onClick={() => addCADShape('torus')} className="bg-zinc-900 hover:bg-zinc-800 border border-white/10 p-2 rounded-lg text-[10px] font-bold text-zinc-300 hover:text-white transition-colors uppercase">
                                        + {t.cadMode.torus}
                                    </button>
                                    <button 
                                        onClick={() => {
                                            const txt = prompt(t.cadMode.textPlaceholder);
                                            if (txt) addCADShape('text', txt);
                                        }} 
                                        className="col-span-2 bg-zinc-900 hover:bg-zinc-800 border border-white/10 p-2 rounded-lg text-[10px] font-bold text-zinc-300 hover:text-white transition-colors uppercase flex items-center justify-center gap-1"
                                    >
                                        <Type size={12} />
                                        <span>+ {t.cadMode.text}</span>
                                    </button>
                                </div>
                            </div>

                            {/* Assembly List and Boolean voxelizer */}
                            {cadObjects.length > 0 && (
                                <div className="space-y-4 pt-3 border-t border-white/5">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] text-muted font-bold block">Lista de Piezas</label>
                                        <button 
                                            onClick={voxelizeAssembly}
                                            className="text-[9px] bg-secondary/15 hover:bg-secondary/25 border border-secondary/30 text-secondary px-2 py-0.5 rounded font-bold font-mono transition-all flex items-center gap-1"
                                            title={t.cadMode.convertVoxelTooltip}
                                        >
                                            <Sparkles size={11} />
                                            <span>{t.cadMode.convertVoxel}</span>
                                        </button>
                                    </div>
                                    <div className="max-h-36 overflow-y-auto border border-white/10 rounded-xl divide-y divide-white/5 bg-black/25">
                                        {cadObjects.map(obj => (
                                            <div 
                                                key={obj.id} 
                                                onClick={() => setSelectedObjectId(obj.id)}
                                                className={`p-2 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                                                    selectedObjectId === obj.id 
                                                    ? 'bg-primary/20 text-white font-bold' 
                                                    : 'text-zinc-400 hover:bg-white/5'
                                                }`}
                                            >
                                                <div className="flex items-center gap-2">
                                                    <div className="w-3.5 h-3.5 rounded border border-white/20" style={{ backgroundColor: obj.color }} />
                                                    <span>{obj.name || obj.type.toUpperCase()}</span>
                                                    {obj.isHole && <span className="text-[9px] bg-red-900/30 text-red-400 px-1 border border-red-500/20 font-bold uppercase rounded">Hueco</span>}
                                                </div>
                                                <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                    <button onClick={() => handleDuplicateObject(obj.id)} className="text-zinc-400 hover:text-white" title="Duplicar">
                                                        <Plus size={12} />
                                                    </button>
                                                    <button onClick={() => handleDeleteObject(obj.id)} className="text-red-400 hover:text-red-300" title="Eliminar">
                                                        <Trash2 size={12} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Object properties controller */}
                            <div className="pt-3 border-t border-white/5">
                                {selectedObjectId ? (
                                    (() => {
                                        const obj = cadObjects.find(o => o.id === selectedObjectId);
                                        if (!obj) return null;
                                        return (
                                            <div className="space-y-4 animate-in fade-in duration-300">
                                                <div className="flex justify-between items-center bg-zinc-900/50 p-2 border border-white/5 rounded-lg">
                                                    <span className="text-xs font-bold text-glow text-secondary uppercase font-mono">{obj.name}</span>
                                                    <div className="flex items-center gap-1.5">
                                                        <label className="text-[10px] text-muted font-bold">{t.cadMode.isHole}</label>
                                                        <input 
                                                            type="checkbox" 
                                                            checked={obj.isHole} 
                                                            onChange={e => handleObjectChange(obj.id, 'isHole', e.target.checked)}
                                                            className="rounded bg-zinc-900 text-red-500 focus:ring-red-500 border-zinc-700"
                                                        />
                                                    </div>
                                                </div>

                                                {/* Translate Sliders / Inputs */}
                                                <div className="space-y-2">
                                                    <label className="text-[10px] text-muted font-bold block">{t.cadMode.position}</label>
                                                    {['X', 'Y', 'Z'].map((axis, idx) => (
                                                        <div key={axis} className="flex items-center gap-2">
                                                            <span className="text-xs font-mono text-zinc-500 w-4">{axis}:</span>
                                                            <input 
                                                                type="range" 
                                                                min="-40" 
                                                                max="40" 
                                                                step="0.5"
                                                                value={obj.position[idx]}
                                                                onChange={e => {
                                                                    const pos = [...obj.position];
                                                                    pos[idx] = Number(e.target.value);
                                                                    handleObjectChange(obj.id, 'position', pos);
                                                                }}
                                                                className="flex-1 accent-primary"
                                                            />
                                                            <input 
                                                                type="number" 
                                                                value={obj.position[idx]} 
                                                                onChange={e => {
                                                                    const pos = [...obj.position];
                                                                    pos[idx] = Number(e.target.value);
                                                                    handleObjectChange(obj.id, 'position', pos);
                                                                }}
                                                                className="w-14 bg-zinc-900 border border-white/10 rounded px-1.5 py-0.5 text-xs font-mono text-center"
                                                            />
                                                        </div>
                                                    ))}
                                                </div>

                                                {/* Scale Sliders / Inputs */}
                                                <div className="space-y-2">
                                                    <label className="text-[10px] text-muted font-bold block">{t.cadMode.dimensions}</label>
                                                    {['Ancho (X)', 'Prof (Y)', 'Alto (Z)'].map((axisLabel, idx) => (
                                                        <div key={axisLabel} className="flex items-center gap-2">
                                                            <span className="text-[10px] text-zinc-500 w-16 truncate">{axisLabel}:</span>
                                                            <input 
                                                                type="range" 
                                                                min="0.5" 
                                                                max="50" 
                                                                step="0.5"
                                                                value={obj.scale[idx]}
                                                                onChange={e => {
                                                                    const sc = [...obj.scale];
                                                                    sc[idx] = Number(e.target.value);
                                                                    handleObjectChange(obj.id, 'scale', sc);
                                                                }}
                                                                className="flex-1 accent-secondary"
                                                            />
                                                            <input 
                                                                type="number" 
                                                                value={obj.scale[idx]} 
                                                                onChange={e => {
                                                                    const sc = [...obj.scale];
                                                                    sc[idx] = Number(e.target.value);
                                                                    handleObjectChange(obj.id, 'scale', sc);
                                                                }}
                                                                className="w-14 bg-zinc-900 border border-white/10 rounded px-1.5 py-0.5 text-xs font-mono text-center text-cyan-400"
                                                            />
                                                        </div>
                                                    ))}
                                                </div>

                                                {/* Rotation Input */}
                                                <div className="space-y-2">
                                                    <label className="text-[10px] text-muted font-bold block">{t.cadMode.rotation}</label>
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-mono text-zinc-500 w-4">Z:</span>
                                                        <input 
                                                            type="range" 
                                                            min="0" 
                                                            max="360" 
                                                            value={obj.rotation[2]}
                                                            onChange={e => {
                                                                const rot = [...obj.rotation];
                                                                rot[2] = Number(e.target.value);
                                                                handleObjectChange(obj.id, 'rotation', rot);
                                                            }}
                                                            className="flex-1 accent-zinc-500"
                                                        />
                                                        <input 
                                                            type="number" 
                                                            value={obj.rotation[2]}
                                                            onChange={e => {
                                                                const rot = [...obj.rotation];
                                                                rot[2] = Number(e.target.value);
                                                                handleObjectChange(obj.id, 'rotation', rot);
                                                            }}
                                                            className="w-14 bg-zinc-900 border border-white/10 rounded px-1.5 py-0.5 text-xs font-mono text-center"
                                                        />
                                                    </div>
                                                </div>

                                                {/* Color Picker & Delete */}
                                                <div className="flex items-center justify-between gap-4">
                                                    <div className="flex items-center gap-2">
                                                        <label className="text-[10px] text-muted font-bold">{t.cadMode.color}</label>
                                                        <input 
                                                            type="color" 
                                                            value={obj.color} 
                                                            onChange={e => handleObjectChange(obj.id, 'color', e.target.value)}
                                                            className="w-6 h-6 border-0 bg-transparent cursor-pointer rounded" 
                                                        />
                                                    </div>
                                                    <button 
                                                        onClick={() => handleDeleteObject(obj.id)}
                                                        className="bg-red-950/40 hover:bg-red-900/60 border border-red-500/20 px-3 py-1.5 rounded-lg text-xs font-bold text-red-400 transition-colors flex items-center gap-1.5"
                                                    >
                                                        <Trash2 size={13} />
                                                        <span>{t.cadMode.delete}</span>
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })()
                                ) : (
                                    <div className="bg-zinc-950/50 p-6 rounded-xl border border-white/5 text-center text-xs text-muted leading-relaxed font-mono">
                                        {t.cadMode.noSelected}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* TAB 4: SLICING / CUTTER & IA PANEL */}
                    {activeTab === 'slice' && (
                        <div className="p-6 space-y-6">
                            <h2 className="text-sm font-bold uppercase tracking-wider text-glow text-primary flex items-center gap-2">
                                <Scissors size={16} />
                                {t.sliceMode.title}
                            </h2>

                            <p className="text-[11px] text-muted leading-relaxed font-mono">
                                {t.sliceMode.desc}
                            </p>

                            {/* STL File Input */}
                            <div 
                                onClick={() => sliceFileInputRef.current?.click()}
                                className="border border-dashed border-white/15 hover:border-primary/50 bg-black/20 hover:bg-black/40 rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 group"
                            >
                                <input 
                                    type="file" 
                                    ref={sliceFileInputRef} 
                                    accept=".stl,.obj,.fbx" 
                                    className="hidden" 
                                    onChange={handleSliceModelUpload} 
                                />
                                {uploadedFile ? (
                                    <div>
                                        <div className="bg-secondary/10 p-3 rounded-xl text-secondary inline-block mb-2 animate-pulse">
                                            <BoxIcon size={24} />
                                        </div>
                                        <p className="text-xs font-bold font-mono text-glow text-secondary max-w-[200px] truncate">{uploadedFile.name}</p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="bg-primary/10 p-3 rounded-xl text-primary group-hover:scale-110 transition-transform">
                                            <Upload size={24} />
                                        </div>
                                        <p className="text-xs text-muted leading-relaxed px-4">{t.sliceMode.uploadModel}</p>
                                    </>
                                )}
                            </div>

                            {uploadedGeom ? (
                                <div className="space-y-5 animate-in fade-in duration-300">
                                    
                                    {/* Height Z Plane Cut Slider */}
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-[10px] font-bold">
                                            <span className="text-muted">{t.sliceMode.cutPlane}</span>
                                            <span className="text-secondary font-mono">{sliceZHeight.toFixed(1)} mm</span>
                                        </div>
                                        <input 
                                            type="range"
                                            min="-30" 
                                            max="30" 
                                            step="0.1"
                                            value={sliceZHeight}
                                            onChange={e => setSliceZHeight(Number(e.target.value))}
                                            className="w-full accent-pink-600"
                                        />
                                    </div>

                                    {/* Action execute button */}
                                    <button
                                        onClick={executeMeshCut}
                                        className="w-full bg-gradient-to-r from-pink-600 to-rose-500 hover:from-pink-600/90 text-white font-bold p-3 rounded-xl text-xs transition-all shadow-[0_0_15px_rgba(219,39,119,0.3)] flex items-center justify-center gap-1.5"
                                    >
                                        <Scissors size={14} />
                                        <span>{t.sliceMode.btnCut}</span>
                                    </button>

                                    {/* AI Assistant recommendations section */}
                                    <div className="space-y-3 pt-3 border-t border-white/5">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-glow text-secondary">
                                            <Sparkles size={14} />
                                            <span>{t.sliceMode.aiTitle}</span>
                                        </div>
                                        <p className="text-[10px] text-muted leading-relaxed font-mono">
                                            {t.sliceMode.aiDesc}
                                        </p>

                                        {isAiAnalyzing ? (
                                            <div className="flex items-center gap-2 p-3 bg-zinc-900/40 border border-white/5 rounded-xl text-xs text-muted font-mono justify-center">
                                                <RefreshCw className="animate-spin w-3.5 h-3.5" />
                                                <span>{t.sliceMode.aiAnalyzing}</span>
                                            </div>
                                        ) : (
                                            <div className="flex flex-col gap-2">
                                                {aiSuggestions.map((s, idx) => (
                                                    <button
                                                        key={idx}
                                                        onClick={() => setSliceZHeight(s.height)}
                                                        className="w-full text-left p-2.5 bg-zinc-900/50 hover:bg-zinc-800 border border-white/5 hover:border-primary/20 rounded-xl text-[10px] font-mono font-medium transition-all text-zinc-300 hover:text-white flex items-center justify-between group"
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <Sparkles size={12} className="text-purple-400 group-hover:scale-110 transition-transform" />
                                                            <span>{s.description}</span>
                                                        </div>
                                                        <span className="text-secondary font-bold">Z = {s.height} mm</span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                </div>
                            ) : (
                                <div className="bg-zinc-950/50 p-6 rounded-xl border border-white/5 text-center text-xs text-muted leading-relaxed font-mono">
                                    {t.sliceMode.noModel}
                                </div>
                            )}

                        </div>
                    )}

                </div>
            </div>
        </div>
    );
}
