export interface DemoModel {
    id: string;
    title: string;
    description: string;
    price: number;
    category: string;
    license: string;
    file_path: string;
    preview_path: string;
    profiles: { full_name: string };
}

export const DEMO_MODELS: DemoModel[] = [
    {
        id: '1',
        title: 'Charizard (Dragón Fuego)',
        description: 'Modelo 3D estilo figura coleccionable listo para impresión FDM o resina. Escala recomendada: 120-180 mm, altura de capa 0.16 mm.',
        price: 0,
        category: 'Characters',
        license: 'CC-BY',
        file_path: 'demo/charizard.stl',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/6.png',
        profiles: { full_name: 'Nintendo Fan' },
    },
    {
        id: '2',
        title: 'Mewtwo (Psíquico)',
        description: 'Escultura detallada para impresión 3D. Incluye pose estable con base circular integrada.',
        price: 0,
        category: 'Characters',
        license: 'CC-BY',
        file_path: 'demo/mewtwo.stl',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/150.png',
        profiles: { full_name: 'Legendary' },
    },
    {
        id: '3',
        title: 'Bulbasaur (Maceta / Figura)',
        description: 'Versión maceta decorativa ideal para suculentas pequeñas. No requiere soportes complejos.',
        price: 0,
        category: 'Characters',
        license: 'CC-BY',
        file_path: 'demo/bulbasaur.stl',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/1.png',
        profiles: { full_name: 'W3D Studio' },
    },
    {
        id: '4',
        title: 'Pikachu (Eléctrico)',
        description: 'Figura STL de Pikachu de alta resolución lista para imprimir y pintar. Relleno sugerido: 15%.',
        price: 0,
        category: 'Characters',
        license: 'CC-BY',
        file_path: 'demo/pikachu.stl',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/25.png',
        profiles: { full_name: 'Ash K.' },
    },
    {
        id: '5',
        title: 'Blastoise (Edición Deluxe)',
        description: 'Modelo premium multi-pieza con cañones separados para facilitar la impresión y el pintado.',
        price: 15,
        category: 'Vehicles',
        license: 'Personal Use',
        file_path: 'demo/blastoise.zip',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/9.png',
        profiles: { full_name: 'W3D Studio' },
    },
    {
        id: '6',
        title: 'Gengar (Lámpara / Diorama)',
        description: 'Diseño premium con base para tira LED o vela electrónica. Ideal para impresión en PLA translúcido o resina.',
        price: 12,
        category: 'Characters',
        license: 'Personal Use',
        file_path: 'demo/gengar.zip',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/94.png',
        profiles: { full_name: 'W3D Studio' },
    },
    {
        id: '7',
        title: 'Lucario (Action Pose)',
        description: 'Escultura dinámica de alta definición con encastres tipo llave para impresión de gran tamaño.',
        price: 20,
        category: 'Characters',
        license: 'Personal Use',
        file_path: 'demo/lucario.zip',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/448.png',
        profiles: { full_name: 'W3D Studio' },
    },
    {
        id: '8',
        title: 'Rayquaza (Articulado Flexi)',
        description: 'Modelo articulado print-in-place sin soportes. Incluye versión STL y 3MF optimizada.',
        price: 25,
        category: 'Vehicles',
        license: 'Personal Use',
        file_path: 'demo/rayquaza.3mf',
        preview_path: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/384.png',
        profiles: { full_name: 'W3D Studio' },
    },
];

export function getDemoModelById(id?: string): DemoModel | undefined {
    if (!id) return undefined;
    return DEMO_MODELS.find((m) => m.id === id);
}
