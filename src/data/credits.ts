import { type Credit, CREDITS as SCENE_CREDITS } from 'keshiki-engine/data/credits';

/** 画面用到的来源登记在渲染库中，这里只补上应用自己的 */
export const CREDITS: { title: string; credits: Credit[] }[] = [
  ...SCENE_CREDITS,
  {
    title: '选择机位',
    credits: [
      {
        use: '地图与地名',
        name: '© OpenStreetMap 贡献者',
        url: 'https://www.openstreetmap.org/copyright',
        terms: 'ODbL 1.0',
        statement: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
      },
      {
        use: '卫星云图',
        name: 'NASA GIBS；Himawari、GOES',
        url: 'https://nasa-gibs.github.io/gibs-api-docs/',
        terms: '开放数据，须致谢',
        statement:
          "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).",
      },
    ],
  },
];
