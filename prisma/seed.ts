import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

interface CategorySeed {
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  sortOrder: number;
}

interface VariantSeed {
  sku: string;
  name: string;
  colorHex?: string;
  imageUrl?: string;
  priceOverride?: number | null;
  stockQuantity: number;
}

interface ProductSeed {
  categorySlug: string;
  slug: string;
  sku: string;
  name: string;
  shortDescription: string;
  description: string;
  thumbnailUrl: string;
  price: number;
  compareAtPrice: number | null;
  ingredients: string;
  benefits: string;
  volume: string;
  packaging: string;
  usageGuide: string;
  storageGuide: string;
  origin: string;
  hasVariants: boolean;
  stockQuantity: number | null;
  isFeatured: boolean;
  isNew: boolean;
  variants: VariantSeed[];
}

interface BlogSeed {
  slug: string;
  title: string;
  categoryName: string;
  excerpt: string;
  content: string;
  coverImageUrl: string;
  isFeatured: boolean;
  publishedAt: Date;
}

const CATEGORIES: CategorySeed[] = [
  {
    slug: 'son-moi',
    name: 'Son môi',
    description:
      'Bộ sưu tập son kem lì, son tint nhung mịn và son dưỡng có màu tôn da châu Á [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    imageUrl: '/images/categories/cat-lips.png',
    sortOrder: 1,
  },
  {
    slug: 'trang-diem-mat',
    name: 'Trang điểm mặt',
    description:
      'Phấn nước cushion mỏng nhẹ, má hồng kem đào và phấn phủ kiềm dầu tự nhiên cho lớp nền hằng ngày [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    imageUrl: '/images/categories/cat-face.png',
    sortOrder: 2,
  },
  {
    slug: 'trang-diem-mat-eye',
    name: 'Trang điểm mắt',
    description:
      'Bảng phấn mắt 4 ô, chì kẻ mày, eyeliner siêu mảnh và mascara chuốt mi cong giữ nếp lâu trôi [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    imageUrl: '/images/categories/cat-eyes.png',
    sortOrder: 3,
  },
];

const PRODUCTS: ProductSeed[] = [
  // === 1. SON MÔI (5 products) ===
  {
    categorySlug: 'son-moi',
    slug: 'son-kem-li-peach-butter-matte',
    sku: 'LMN-LIP-001',
    name: 'Son Kem Lì Peach Butter Matte Lip Cream',
    shortDescription:
      'Chất son kem lì mịn như bơ, che phủ rãnh môi tự nhiên và bền màu nhiều giờ [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Son Kem Lì Peach Butter Matte Lip Cream mang đến hiệu ứng lì mềm mại không gây khô căng. Công thức giàu dầu hạt Jojoba và Vitamin E giúp đôi môi giữ được độ ẩm mịn suốt ngày dài. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/lip-cream-matte.png',
    price: 299000,
    compareAtPrice: 350000,
    ingredients: 'Dimethicone, Isododecane, Simmondsia Chinensis Seed Oil, Tocopheryl Acetate, CI 15850, CI 77491.',
    benefits: 'Màu son lên chuẩn từ lần chạm đầu tiên, chất son nhẹ môi, phù hợp trang điểm đi học và đi làm.',
    volume: '4.5g',
    packaging: 'Thỏi nhựa nhám nắp vàng bơ kèm cọ vát xéo dễ viền môi.',
    usageGuide: 'Thoa trực tiếp từ lòng môi và tán đều bằng cọ hoặc đầu ngón tay để tạo hiệu ứng mờ tự nhiên.',
    storageGuide: 'Đậy nắp kín sau khi dùng, bảo quản nơi khô ráo, tránh ánh nắng trực tiếp.',
    origin: 'Hàn Quốc (Gia công mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: true,
    variants: [
      {
        sku: 'LMN-LIP-001-01',
        name: '01 Coral Sugar (Cam San Hô)',
        colorHex: '#E88B72',
        imageUrl: '/images/products/lip-cream-matte.png',
        priceOverride: null,
        stockQuantity: 25,
      },
      {
        sku: 'LMN-LIP-001-02',
        name: '02 Terracotta Rose (Đất Nung Ánh Hồng)',
        colorHex: '#C98064',
        imageUrl: '/images/products/lip-cream-matte.png',
        priceOverride: null,
        stockQuantity: 18,
      },
      {
        sku: 'LMN-LIP-001-03',
        name: '03 Peach Milk (Hồng Đào Sữa)',
        colorHex: '#F2A391',
        imageUrl: '/images/products/lip-cream-matte.png',
        priceOverride: 310000,
        stockQuantity: 15,
      },
    ],
  },
  {
    categorySlug: 'son-moi',
    slug: 'son-tint-nhung-velvet-glow',
    sku: 'LMN-LIP-002',
    name: 'Son Tint Nhung Velvet Glow Tint',
    shortDescription:
      'Kết cấu tint nhung nhẹ tênh với lớp stain giữ màu tươi tắn suốt cả ngày [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Velvet Glow Tint kết hợp độ bám màu của son tint và độ mềm mượt của son nhung, giúp gương mặt bừng sáng chỉ với một lớp mỏng nhẹ. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/lip-velvet-tint.png',
    price: 269000,
    compareAtPrice: 320000,
    ingredients: 'Water, Dimethicone, Glycerin, Butylene Glycol, Rosa Canina Fruit Oil, Tocopherol.',
    benefits: 'Dễ dàng đánh lòng môi hoặc toàn môi, lớp tint tiệp màu tự nhiên.',
    volume: '4.0g',
    packaging: 'Thân trụ thủy tinh mờ tối giản.',
    usageGuide: 'Chấm 2-3 điểm ở lòng môi và bặm nhẹ, chồng thêm lớp nếu muốn màu đậm hơn.',
    storageGuide: 'Bảo quản ở nhiệt độ phòng dưới 30°C.',
    origin: 'Việt Nam / Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: false,
    variants: [
      {
        sku: 'LMN-LIP-002-01',
        name: '01 Berry Apricot (Mơ Đỏ)',
        colorHex: '#C95D5B',
        imageUrl: '/images/products/lip-velvet-tint.png',
        priceOverride: null,
        stockQuantity: 22,
      },
      {
        sku: 'LMN-LIP-002-02',
        name: '02 Honey Fig (Sung Ngọt)',
        colorHex: '#B86A5C',
        imageUrl: '/images/products/lip-velvet-tint.png',
        priceOverride: null,
        stockQuantity: 14,
      },
      {
        sku: 'LMN-LIP-002-03',
        name: '03 Brick Latte (Nâu Gạch)',
        colorHex: '#9C4D43',
        imageUrl: '/images/products/lip-velvet-tint.png',
        priceOverride: null,
        stockQuantity: 12,
      },
    ],
  },
  {
    categorySlug: 'son-moi',
    slug: 'son-duong-co-mau-honey-balm',
    sku: 'LMN-LIP-003',
    name: 'Son Dưỡng Có Màu Honey Peach Lip Balm',
    shortDescription:
      'Son dưỡng tan chảy trên môi với sắc hồng cam nhẹ nhàng và hương đào ngọt dịu [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Sản phẩm 2 trong 1 vừa dưỡng ẩm chuyên sâu nhờ bơ hạt mỡ và sáp ong, vừa mang lại sắc môi tươi tắn tự nhiên cho những ngày trang điểm tối giản. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/lip-balm-tinted.png',
    price: 219000,
    compareAtPrice: 250000,
    ingredients: 'Ricinus Communis Seed Oil, Butyrospermum Parkii Butter, Cera Alba, Squalane, CI 15985.',
    benefits: 'Làm dịu môi khô nứt, tạo độ căng mọng nhẹ tự nhiên.',
    volume: '3.5g',
    packaging: 'Thỏi vặn màu vàng bơ pastel.',
    usageGuide: 'Thoa bất cứ khi nào môi cần cấp ẩm hoặc trước lớp son lì 5 phút.',
    storageGuide: 'Tránh để gần nguồn nhiệt cao để không làm mềm sáp son.',
    origin: 'Việt Nam (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: true,
    variants: [
      {
        sku: 'LMN-LIP-003-01',
        name: '01 Sheer Peach (Đào Trong Suốt)',
        colorHex: '#F5B8A6',
        imageUrl: '/images/products/lip-balm-tinted.png',
        priceOverride: null,
        stockQuantity: 30,
      },
      {
        sku: 'LMN-LIP-003-02',
        name: '02 Rosy Dew (Hồng Sương)',
        colorHex: '#E07A7A',
        imageUrl: '/images/products/lip-balm-tinted.png',
        priceOverride: null,
        stockQuantity: 20,
      },
    ],
  },
  {
    categorySlug: 'son-moi',
    slug: 'son-bong-cang-mong-butter-gloss',
    sku: 'LMN-LIP-004',
    name: 'Son Bóng Căng Mọng Butter Dew Lip Gloss',
    shortDescription:
      'Hiệu ứng môi căng bóng như phủ mật ong, không bết dính và có ánh nhũ mịn [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Butter Dew Lip Gloss tạo lớp màng bóng trong trẻo giúp đôi môi trông đầy đặn hơn. Có thể dùng riêng hoặc phủ lên trên son kem lì để biến hóa phong cách. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/lip-gloss-plump.png',
    price: 249000,
    compareAtPrice: null,
    ingredients: 'Polybutene, Octyldodecanol, Simmondsia Chinensis Oil, Mentha Piperita Oil, Tocopheryl Acetate.',
    benefits: 'Giữ độ bóng mượt dễ chịu, mang lại cảm giác mát nhẹ.',
    volume: '5.0ml',
    packaging: 'Tuýp cọ đầu silicone dễ lau sạch sau khi phủ lên son màu.',
    usageGuide: 'Quét một lớp mỏng ở giữa lòng môi để tạo hiệu ứng căng tròn.',
    storageGuide: 'Bảo quản nơi thoáng mát, đậy chặt nắp sau khi dùng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 35,
    isFeatured: false,
    isNew: false,
    variants: [],
  },
  {
    categorySlug: 'son-moi',
    slug: 'son-but-chi-blur-lip-crayon',
    sku: 'LMN-LIP-005',
    name: 'Son Bút Chì Viền Môi Blur Lip Crayon',
    shortDescription:
      'Đầu chì mềm mịn giúp định hình viền môi đầy đặn và tán mờ chuẩn phong cách Hàn [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Blur Lip Crayon có đầu bút vừa vặn giúp vẽ viền môi sắc nét hoặc tán toàn môi nhanh chóng trong 10 giây. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/lip-crayon-blur.png',
    price: 199000,
    compareAtPrice: 240000,
    ingredients: 'Cyclopentasiloxane, Synthetic Wax, Mica, Silica, Caprylic/Capric Triglyceride.',
    benefits: 'Che khuyết điểm viền môi thâm, hỗ trợ phối màu ombre dễ dàng.',
    volume: '2.2g',
    packaging: 'Bút vặn tự động không cần chuốt.',
    usageGuide: 'Kẻ nhẹ viền môi ngoài trước khi tô màu son chính.',
    storageGuide: 'Không vặn đầu son quá cao khi sử dụng để tránh gãy.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: false,
    variants: [
      {
        sku: 'LMN-LIP-005-01',
        name: '01 Nude Almond (Hạnh Nhân)',
        colorHex: '#D8A28C',
        imageUrl: '/images/products/lip-crayon-blur.png',
        priceOverride: null,
        stockQuantity: 24,
      },
      {
        sku: 'LMN-LIP-005-02',
        name: '02 Dusty Mauve (Hồng Khô)',
        colorHex: '#C28489',
        imageUrl: '/images/products/lip-crayon-blur.png',
        priceOverride: null,
        stockQuantity: 19,
      },
    ],
  },

  // === 2. TRANG ĐIỂM MẶT (5 products) ===
  {
    categorySlug: 'trang-diem-mat',
    slug: 'phan-nuoc-cushion-matte-glow',
    sku: 'LMN-FACE-001',
    name: 'Phấn Nước Lemonade Matte & Glow Cushion',
    shortDescription:
      'Lớp nền bán lì mỏng mịn, che phủ tự nhiên lỗ chân lông và bền màu suốt 8 giờ [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Phấn nước thiết kế riêng cho khí hậu nhiệt đới nóng ẩm, cân bằng giữa độ kiềm dầu vùng chữ T và độ ẩm mịn ở hai bên má. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/cushion-matte-glow.png',
    price: 389000,
    compareAtPrice: 450000,
    ingredients: 'Water, Cyclopentasiloxane, Titanium Dioxide, Niacinamide, Centella Asiatica Extract.',
    benefits: 'Tệp nhanh vào da, hạn chế xuống tông và không gây bí bách.',
    volume: '15g',
    packaging: 'Hộp tròn kem bơ kèm gương và bông phấn giọt nước.',
    usageGuide: 'Ấn nhẹ bông phấn vào lõi cushion và dặm đều từng vùng da theo chuyển động vỗ nhẹ.',
    storageGuide: 'Đóng chặt nắp trong sau mỗi lần dùng để tránh bay hơi tinh chất.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: true,
    variants: [
      {
        sku: 'LMN-FACE-001-01',
        name: 'A01 Light (Da Sáng)',
        colorHex: '#F3DFC8',
        imageUrl: '/images/products/cushion-matte-glow.png',
        priceOverride: null,
        stockQuantity: 20,
      },
      {
        sku: 'LMN-FACE-001-02',
        name: 'A02 Natural (Da Tự Nhiên)',
        colorHex: '#E8CBB0',
        imageUrl: '/images/products/cushion-matte-glow.png',
        priceOverride: null,
        stockQuantity: 25,
      },
      {
        sku: 'LMN-FACE-001-03',
        name: 'A03 Warm Medium (Da Trung Bình Ấm)',
        colorHex: '#D8B392',
        imageUrl: '/images/products/cushion-matte-glow.png',
        priceOverride: null,
        stockQuantity: 15,
      },
    ],
  },
  {
    categorySlug: 'trang-diem-mat',
    slug: 'ma-hong-kem-peach-souffle-blush',
    sku: 'LMN-FACE-002',
    name: 'Má Hồng Kem Peach Soufflé Liquid Blush',
    shortDescription:
      'Má hồng dạng lỏng mịn mượt, dễ tán bằng tay cho đôi gò má ửng hồng tự nhiên [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Chỉ cần 1–2 chấm nhỏ, Peach Soufflé Liquid Blush nhanh chóng hòa quyện vào lớp nền mà không làm xê dịch kem nền bên dưới. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/liquid-blush-peach.png',
    price: 259000,
    compareAtPrice: 299000,
    ingredients: 'Water, Dimethicone, Phenyl Trimethicone, Glycerin, Tocopheryl Acetate, CI 15850.',
    benefits: 'Tạo hiệu ứng da căng khỏe tự nhiên, dễ kiểm soát độ đậm nhạt.',
    volume: '7.5ml',
    packaging: 'Chai thủy tinh nhỏ gọn kèm đầu cọ bông mềm.',
    usageGuide: 'Chấm 1 điểm lên gò má và tán nhẹ bằng đầu ngón tay hoặc mút ẩm.',
    storageGuide: 'Tránh ánh nắng trực tiếp và nhiệt độ cao.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: true,
    variants: [
      {
        sku: 'LMN-FACE-002-01',
        name: '01 Sunlit Peach (Cam Đào)',
        colorHex: '#F39E83',
        imageUrl: '/images/products/liquid-blush-peach.png',
        priceOverride: null,
        stockQuantity: 22,
      },
      {
        sku: 'LMN-FACE-002-02',
        name: '02 Milk Rose (Hồng Sữa)',
        colorHex: '#E9949F',
        imageUrl: '/images/products/liquid-blush-peach.png',
        priceOverride: null,
        stockQuantity: 18,
      },
      {
        sku: 'LMN-FACE-002-03',
        name: '03 Baked Apricot (Mơ Cháy)',
        colorHex: '#D58468',
        imageUrl: '/images/products/liquid-blush-peach.png',
        priceOverride: null,
        stockQuantity: 12,
      },
    ],
  },
  {
    categorySlug: 'trang-diem-mat',
    slug: 'phan-phu-kiem-dau-silk-powder',
    sku: 'LMN-FACE-003',
    name: 'Phấn Phủ Kiềm Dầu Silk Blur Setting Powder',
    shortDescription:
      'Hạt phấn siêu mịn trong suốt giúp khóa chặt lớp nền và làm mờ lỗ chân lông tức thì [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Silk Blur Setting Powder hấp thụ dầu thừa nhẹ nhàng mà không làm mốc nền hay trắng bệch dưới ánh đèn flash. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/setting-powder-silk.png',
    price: 279000,
    compareAtPrice: 320000,
    ingredients: 'Silica, Mica, Polymethyl Methacrylate, Dimethicone, Camellia Sinensis Leaf Extract.',
    benefits: 'Cố định lớp trang điểm gọn ráo, giảm bóng dầu vùng chữ T.',
    volume: '8.0g',
    packaging: 'Hộp phấn có lưới lọc thông minh kèm bông phấn nhung mềm.',
    usageGuide: 'Lấy lượng phấn vừa đủ, gõ nhẹ phấn thừa rồi dặm nhẹ lên vùng chữ T và toàn mặt.',
    storageGuide: 'Để nơi khô thoáng, tránh ẩm ướt.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 28,
    isFeatured: false,
    isNew: false,
    variants: [],
  },
  {
    categorySlug: 'trang-diem-mat',
    slug: 'che-khuyet-diem-perfect-cover',
    sku: 'LMN-FACE-004',
    name: 'Kem Che Khuyết Điểm Smooth Cover Concealer',
    shortDescription:
      'Độ che phủ cao cho quầng thâm và nốt mụn nhỏ nhưng vẫn giữ bề mặt mịn mượt [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Kết cấu kem dẻo dễ tán không đọng vào nếp nhăn dưới mắt, giúp vùng da khuyết điểm đồng đều màu sắc với lớp nền. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/concealer-cover.png',
    price: 229000,
    compareAtPrice: null,
    ingredients: 'Water, Cyclopentasiloxane, Titanium Dioxide, Butylene Glycol, Panthenol.',
    benefits: 'Che phủ linh hoạt từ trung bình đến cao, lâu xuống tông.',
    volume: '6.0g',
    packaging: 'Ống thon gọn kèm cọ mảnh chấm điểm chính xác.',
    usageGuide: 'Chấm trực tiếp lên vùng cần che phủ, đợi 10 giây rồi tán nhẹ viền bằng cọ hoặc ngón tay.',
    storageGuide: 'Bảo quản nơi mát, đậy nắp sau khi dùng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: false,
    variants: [
      {
        sku: 'LMN-FACE-004-01',
        name: '01 Ivory (Sáng Ngà)',
        colorHex: '#F2DEC6',
        imageUrl: '/images/products/concealer-cover.png',
        priceOverride: null,
        stockQuantity: 20,
      },
      {
        sku: 'LMN-FACE-004-02',
        name: '02 Sand Beige (Tự Nhiên)',
        colorHex: '#E0C09E',
        imageUrl: '/images/products/concealer-cover.png',
        priceOverride: null,
        stockQuantity: 17,
      },
    ],
  },
  {
    categorySlug: 'trang-diem-mat',
    slug: 'sap-bat-sang-butter-highlighter-balm',
    sku: 'LMN-FACE-005',
    name: 'Sáp Bắt Sáng Butter Glow Highlighter Balm',
    shortDescription:
      'Thanh bắt sáng dạng sáp ánh ngọc trai sâm-panh cho hiệu ứng da căng bóng tự nhiên [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Không chứa hạt nhũ to thô ráp, Butter Glow Highlighter Balm tan nhẹ trên gò má, sống mũi và xương quai xanh tạo ánh sáng dịu mắt. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/highlighter-balm.png',
    price: 289000,
    compareAtPrice: 330000,
    ingredients: 'Diisostearyl Malate, Synthetic Fluorphlogopite, Mica, Simmondsia Chinensis Oil, Titanium Dioxide.',
    benefits: 'Hiệu ứng bắt sáng trong veo chuẩn editorial, không làm xê dịch nền.',
    volume: '7.0g',
    packaging: 'Thanh vặn tiện lợi mang theo túi xách.',
    usageGuide: 'Chạm nhẹ đầu sáp lên ngón tay rồi dặm lên điểm cao gò má và đầu mũi.',
    storageGuide: 'Đậy nắp bảo vệ và giữ nơi thoáng mát.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 22,
    isFeatured: false,
    isNew: true,
    variants: [],
  },

  // === 3. TRANG ĐIỂM MẮT (5 products) ===
  {
    categorySlug: 'trang-diem-mat-eye',
    slug: 'bang-phan-mat-4-o-warm-peach',
    sku: 'LMN-EYE-001',
    name: 'Bảng Phấn Mắt 4 Ô Warm Peach Eyeshadow Quad',
    shortDescription:
      '4 ô màu phối hợp hài hòa giữa lì mịn và nhũ ngọc trai cho đôi mắt ấm áp [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Bảng mắt 4 ô được phối màu tinh gọn gồm 2 ô lì trung tính, 1 ô chuyển màu đào đất và 1 ô nhũ lấp lánh dễ dùng hằng ngày. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/eyeshadow-quad-warm.png',
    price: 349000,
    compareAtPrice: 399000,
    ingredients: 'Talc, Mica, Silica, Magnesium Stearate, Dimethicone, Synthetic Fluorphlogopite.',
    benefits: 'Hạt phấn bám tốt, ít rơi bụi phấn, phù hợp cả người mới tập trang điểm.',
    volume: '6.4g (4 x 1.6g)',
    packaging: 'Hộp vuông nắp trong suốt viền kem bơ.',
    usageGuide: 'Dùng cọ tán đều màu nhạt làm nền, nhấn đuôi mắt bằng tông nâu ấm và chấm nhũ ở giữa bầu mắt.',
    storageGuide: 'Tránh làm rơi va đập mạnh và tránh nơi ẩm.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: false,
    variants: [
      {
        sku: 'LMN-EYE-001-01',
        name: '01 Honey Peach (Đào Mật Ong)',
        colorHex: '#DDA083',
        imageUrl: '/images/products/eyeshadow-quad-warm.png',
        priceOverride: null,
        stockQuantity: 19,
      },
      {
        sku: 'LMN-EYE-001-02',
        name: '02 Caramel Cocoa (Nâu Ca Cao)',
        colorHex: '#9C6D55',
        imageUrl: '/images/products/eyeshadow-quad-warm.png',
        priceOverride: null,
        stockQuantity: 16,
      },
    ],
  },
  {
    categorySlug: 'trang-diem-mat-eye',
    slug: 'but-ke-mat-sieu-manh-slim-gel',
    sku: 'LMN-EYE-002',
    name: 'Chì Kẻ Mắt Gel Siêu Mảnh Slim Gel Eyeliner',
    shortDescription:
      'Đầu chì gel 2mm lướt êm trên mí mắt, chống lem trôi với nước và dầu thừa [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Slim Gel Eyeliner giúp đi đường viền sát chân mi tự nhiên hoặc kéo đuôi mắt thanh thoát mà không bị rít da mí. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/eyeliner-slim-gel.png',
    price: 179000,
    compareAtPrice: 210000,
    ingredients: 'Trimethylsiloxysilicate, Cyclopentasiloxane, Polyethylene, Synthetic Wax, CI 77499.',
    benefits: 'Khô nhanh sau vài giây, hạn chế lem xuống bọng mắt.',
    volume: '0.14g',
    packaging: 'Bút vặn một chiều siêu mảnh.',
    usageGuide: 'Vặn lên khoảng 1mm khi kẻ sát chân mi và đậy nắp nghe tiếng tách để giữ độ mềm của ngòi.',
    storageGuide: 'Luôn đóng chặt nắp ngay sau khi dùng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: false,
    variants: [
      {
        sku: 'LMN-EYE-002-01',
        name: '01 Espresso Black (Đen Nâu Đậm)',
        colorHex: '#2B221E',
        imageUrl: '/images/products/eyeliner-slim-gel.png',
        priceOverride: null,
        stockQuantity: 28,
      },
      {
        sku: 'LMN-EYE-002-02',
        name: '02 Dark Choco (Nâu Socola)',
        colorHex: '#593E33',
        imageUrl: '/images/products/eyeliner-slim-gel.png',
        priceOverride: null,
        stockQuantity: 24,
      },
    ],
  },
  {
    categorySlug: 'trang-diem-mat-eye',
    slug: 'mascara-chuot-mi-cong-curl-fix',
    sku: 'LMN-EYE-003',
    name: 'Mascara Giữ Nếp Mi Cong Curl Fix Mascara',
    shortDescription:
      'Đầu chải cong ôm sát hàng mi, giúp mi tơi dài và giữ độ cong tự nhiên suốt nhiều giờ [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Công thức sợi tơ mảnh nhẹ giúp hàng mi dày tơi tự nhiên không vón cục, dễ dàng làm sạch với nước tẩy trang chuyên dụng cho mắt môi. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/mascara-curl-fix.png',
    price: 239000,
    compareAtPrice: 280000,
    ingredients: 'Isododecane, Trimethylsiloxysilicate, Ceresin, Disteardimonium Hectorite, CI 77499.',
    benefits: 'Nâng mi cong tự nhiên cho hàng mi thẳng và ngắn, không nặng mắt.',
    volume: '7.5g',
    packaging: 'Thân trụ phủ nhám màu hồng đào.',
    usageGuide: 'Bấm cong mi trước, sau đó chải theo đường ziczac từ chân mi hướng ra ngọn.',
    storageGuide: 'Tránh bơm cọ nhiều lần để hạn chế không khí làm khô mực mascara.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 30,
    isFeatured: true,
    isNew: false,
    variants: [],
  },
  {
    categorySlug: 'trang-diem-mat-eye',
    slug: 'chi-ke-may-hai-dau-duo-brow-pencil',
    sku: 'LMN-EYE-004',
    name: 'Chì Kẻ Mày Hai Đầu Duo Brow Pencil',
    shortDescription:
      'Đầu chì vát tam giác dễ phác dáng mày kèm đầu cọ xoắn tán đều sợi tự nhiên [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Duo Brow Pencil có độ cứng vừa phải giúp phẩy sợi tự nhiên mà không bị bết màu, phù hợp cho cả người mới bắt đầu. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/brow-pencil-duo.png',
    price: 169000,
    compareAtPrice: null,
    ingredients: 'Hydrogenated Soybean Oil, Synthetic Fluorphlogopite, Stearic Acid, Cera Alba, CI 77492.',
    benefits: 'Tạo dáng mày cân đối, giữ màu gọn gàng cả ngày.',
    volume: '0.25g',
    packaging: 'Bút hai đầu: 1 đầu chì vát, 1 đầu chải spoolie.',
    usageGuide: 'Chải nhẹ lông mày theo chiều mọc, phẩy sợi từ phần giữa đến đuôi rồi tán lại bằng đầu cọ.',
    storageGuide: 'Để nơi khô ráo, đậy đủ hai nắp sau khi dùng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: false,
    variants: [
      {
        sku: 'LMN-EYE-004-01',
        name: '01 Dark Brown (Nâu Đậm)',
        colorHex: '#4E3B31',
        imageUrl: '/images/products/brow-pencil-duo.png',
        priceOverride: null,
        stockQuantity: 26,
      },
      {
        sku: 'LMN-EYE-004-02',
        name: '02 Ash Taupe (Nâu Xám Khói)',
        colorHex: '#6F6157',
        imageUrl: '/images/products/brow-pencil-duo.png',
        priceOverride: null,
        stockQuantity: 21,
      },
    ],
  },
  {
    categorySlug: 'trang-diem-mat-eye',
    slug: 'nhu-mat-nuoc-sparkling-liquid-eye',
    sku: 'LMN-EYE-005',
    name: 'Nhũ Mắt Nước Lấp Lánh Dewy Liquid Glitter',
    shortDescription:
      'Nhũ mắt dạng lỏng gốc nước dễ chịu, bám chắc vào bầu mắt và bọng mắt dưới [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP].',
    description:
      'Kết hợp ánh nhũ mịn và hạt kim tuyến đa sắc cỡ nhỏ giúp đôi mắt bắt sáng tinh tế cho các buổi dạo phố hoặc tiệc tối. [DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP]',
    thumbnailUrl: '/images/products/glitter-liquid-eye.png',
    price: 209000,
    compareAtPrice: 245000,
    ingredients: 'Water, Calcium Aluminum Borosilicate, Glycerin, Butylene Glycol, Carbomer.',
    benefits: 'Không rơi bụi kim tuyến vào mắt sau khi khô, dễ tẩy trang bằng nước ấm.',
    volume: '3.2g',
    packaging: 'Lọ trong kèm cọ đầu mảnh dễ chấm vào khóe mắt.',
    usageGuide: 'Chấm lượng nhỏ lên giữa bầu mắt hoặc bọng mắt dưới rồi tán nhẹ bằng đầu ngón tay.',
    storageGuide: 'Đóng nắp chặt để giữ kết cấu gel nước mịn mượt.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: true,
    variants: [
      {
        sku: 'LMN-EYE-005-01',
        name: '01 Champagne Dew (Ánh Vàng Bơ)',
        colorHex: '#F5D78E',
        imageUrl: '/images/products/glitter-liquid-eye.png',
        priceOverride: null,
        stockQuantity: 18,
      },
      {
        sku: 'LMN-EYE-005-02',
        name: '02 Peach Quartz (Hồng Thạch Anh)',
        colorHex: '#F5B8A6',
        imageUrl: '/images/products/glitter-liquid-eye.png',
        priceOverride: null,
        stockQuantity: 16,
      },
    ],
  },
];

const BLOG_POSTS: BlogSeed[] = [
  {
    slug: 'bi-quyet-chon-mau-son-peach-butter-ton-da-chau-a',
    title: 'Bí quyết chọn tông son Peach & Terracotta tôn da cho ngày nắng',
    categoryName: 'Cẩm nang môi xinh',
    excerpt:
      'Gợi ý cách phối sắc cam san hô, hồng đào sữa và đất nung giúp gương mặt bừng sáng tự nhiên dù chỉ trang điểm nhẹ.',
    content:
      'Lựa chọn màu son phù hợp với sắc độ da giúp tổng thể gương mặt trở nên hài hòa và tràn đầy sức sống. Với làn da tông ấm phổ biến ở châu Á, các sắc son cam san hô (Coral Sugar) hay đất nung ánh hồng (Terracotta Rose) mang lại vẻ rạng rỡ mà không kén trang phục.\n\nMẹo nhỏ từ LEMONADE: Hãy dưỡng ẩm môi trước 5 phút bằng son dưỡng mật ong, thấm nhẹ lớp dầu thừa rồi tán một lớp son kem mỏng ở lòng môi. Nếu muốn tham dự buổi hẹn tối, bạn có thể chồng thêm một lớp son bóng trong trẻo ở giữa môi để tăng hiệu ứng căng mọng.\n\n[DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP — Nhóm 4 Thương mại điện tử]',
    coverImageUrl: '/images/blog/blog-1.png',
    isFeatured: true,
    publishedAt: new Date('2026-12-01T08:00:00.000Z'),
  },
  {
    slug: 'chu-trinh-lop-nen-mong-nhe-ben-lau-trong-thoi-tiet-nong-am',
    title: '5 bước giữ lớp nền Cushion mỏng nhẹ, không xuống tông cả ngày dài',
    categoryName: 'Kỹ thuật nền đẹp',
    excerpt:
      'Từ bước dưỡng ẩm tối giản đến kỹ thuật dặm phấn nước đúng lực và khóa nền bằng phấn phủ kiềm dầu vùng chữ T.',
    content:
      'Trong thời tiết nóng ẩm, lớp nền dày dễ gây nặng mặt và nhanh xuống tông vào buổi chiều. Thay vì thoa nhiều lớp kem đặc, bạn hãy ưu tiên làm sạch dịu nhẹ, cấp ẩm vừa đủ và để kem dưỡng thấm hoàn toàn khoảng 3 phút trước khi đánh nền.\n\nKhi sử dụng cushion, hãy lấy một lượng phấn vừa đủ lên bông mút, dặm bớt ở nắp hộp rồi tán đều từ vùng trung tâm gò má ra ngoài. Cuối cùng, dùng phấn phủ kiềm dầu siêu mịn dặm nhẹ ở vùng cánh mũi và trán để lớp trang điểm bền đẹp tự nhiên.\n\n[DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP — Nhóm 4 Thương mại điện tử]',
    coverImageUrl: '/images/blog/blog-2.png',
    isFeatured: true,
    publishedAt: new Date('2026-12-05T08:00:00.000Z'),
  },
  {
    slug: 'phong-cach-trang-diem-everyday-beauty-trong-10-phut',
    title: 'Makeup 10 phút chuẩn “Your Everyday Beauty” cho nàng bận rộn',
    categoryName: 'Góc cảm hứng',
    excerpt:
      'Chỉ với 4 món cơ bản gồm cushion, má hồng kem đào, chì kẻ mày và son tint nhung, bạn đã sẵn sàng tự tin xuống phố.',
    content:
      'Trang điểm hằng ngày không cần quá cầu kỳ nhiều bước. Triết lý "A little glow, a lot of you" hướng đến việc tôn lên đường nét sẵn có của bạn một cách nhanh gọn và thoải mái nhất.\n\n1. Dặm một lớp cushion mỏng đều màu da.\n2. Phẩy nhẹ chì kẻ mày hai đầu và chải đều bằng đầu spoolie.\n3. Chấm má hồng kem đào lên gò má và tán nhẹ cả lên sống mũi để tạo nét tươi tắn.\n4. Hoàn thiện bằng một lớp son tint nhung nhẹ môi.\n\n[DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP — Nhóm 4 Thương mại điện tử]',
    coverImageUrl: '/images/blog/blog-3.png',
    isFeatured: false,
    publishedAt: new Date('2026-12-09T08:00:00.000Z'),
  },
  {
    slug: 'cach-bao-quan-va-ve-sinh-dung-cu-trang-diem-dung-chuan',
    title: 'Cách bảo quản mỹ phẩm và vệ sinh bông phấn để da luôn khỏe',
    categoryName: 'Chăm sóc & Bảo quản',
    excerpt:
      'Những thói quen nhỏ nhưng quan trọng giúp kéo dài tuổi thọ sản phẩm trang điểm và hạn chế bít tắc lỗ chân lông.',
    content:
      'Bông phấn cushion và cọ trang điểm tiếp xúc trực tiếp với da mỗi ngày nên cần được làm sạch định kỳ 1–2 lần mỗi tuần bằng dung dịch dịu nhẹ và phơi khô tự nhiên ở nơi thoáng gió.\n\nNgoài ra, hãy đậy chặt nắp khay bên trong của hộp phấn nước, tránh để son và cushion gần cửa sổ có nắng gắt hoặc trong cốp xe nhiệt độ cao để bảo toàn kết cấu sản phẩm.\n\n[DỮ LIỆU MẪU PHỤC VỤ HỌC TẬP — Nhóm 4 Thương mại điện tử]',
    coverImageUrl: '/images/blog/blog-4.png',
    isFeatured: false,
    publishedAt: new Date('2026-12-12T08:00:00.000Z'),
  },
];

export async function seedDatabase(prisma: PrismaClient): Promise<{
  categoriesCount: number;
  productsCount: number;
  blogPostsCount: number;
}> {
  const categoryMap = new Map<string, string>();

  for (const cat of CATEGORIES) {
    const upserted = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {
        name: cat.name,
        description: cat.description,
        imageUrl: cat.imageUrl,
        sortOrder: cat.sortOrder,
        isActive: true,
      },
      create: {
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        imageUrl: cat.imageUrl,
        sortOrder: cat.sortOrder,
        isActive: true,
      },
    });
    categoryMap.set(cat.slug, upserted.id);
  }

  for (const prod of PRODUCTS) {
    const categoryId = categoryMap.get(prod.categorySlug);
    if (!categoryId) {
      throw new Error(`Missing category for slug ${prod.categorySlug}`);
    }

    const upsertedProduct = await prisma.product.upsert({
      where: { slug: prod.slug },
      update: {
        categoryId,
        sku: prod.sku,
        name: prod.name,
        brand: 'LEMONADE',
        shortDescription: prod.shortDescription,
        description: prod.description,
        thumbnailUrl: prod.thumbnailUrl,
        price: prod.price,
        compareAtPrice: prod.compareAtPrice,
        ingredients: prod.ingredients,
        benefits: prod.benefits,
        volume: prod.volume,
        packaging: prod.packaging,
        usageGuide: prod.usageGuide,
        storageGuide: prod.storageGuide,
        origin: prod.origin,
        hasVariants: prod.hasVariants,
        stockQuantity: prod.hasVariants ? null : prod.stockQuantity,
        isFeatured: prod.isFeatured,
        isNew: prod.isNew,
        isActive: true,
      },
      create: {
        categoryId,
        slug: prod.slug,
        sku: prod.sku,
        name: prod.name,
        brand: 'LEMONADE',
        shortDescription: prod.shortDescription,
        description: prod.description,
        thumbnailUrl: prod.thumbnailUrl,
        price: prod.price,
        compareAtPrice: prod.compareAtPrice,
        ingredients: prod.ingredients,
        benefits: prod.benefits,
        volume: prod.volume,
        packaging: prod.packaging,
        usageGuide: prod.usageGuide,
        storageGuide: prod.storageGuide,
        origin: prod.origin,
        hasVariants: prod.hasVariants,
        stockQuantity: prod.hasVariants ? null : prod.stockQuantity,
        isFeatured: prod.isFeatured,
        isNew: prod.isNew,
        isActive: true,
      },
    });

    // Synchronize gallery images cleanly without duplicating rows across re-runs
    await prisma.productImage.deleteMany({
      where: { productId: upsertedProduct.id },
    });
    await prisma.productImage.create({
      data: {
        productId: upsertedProduct.id,
        imageUrl: prod.thumbnailUrl,
        altText: `${prod.name} - Ảnh chính`,
        sortOrder: 0,
      },
    });

    for (const variant of prod.variants) {
      await prisma.productVariant.upsert({
        where: { sku: variant.sku },
        update: {
          productId: upsertedProduct.id,
          name: variant.name,
          colorHex: variant.colorHex ?? null,
          imageUrl: variant.imageUrl ?? null,
          priceOverride: variant.priceOverride ?? null,
          stockQuantity: variant.stockQuantity,
          isActive: true,
        },
        create: {
          productId: upsertedProduct.id,
          sku: variant.sku,
          name: variant.name,
          colorHex: variant.colorHex ?? null,
          imageUrl: variant.imageUrl ?? null,
          priceOverride: variant.priceOverride ?? null,
          stockQuantity: variant.stockQuantity,
          isActive: true,
        },
      });
    }
  }

  for (const post of BLOG_POSTS) {
    await prisma.blogPost.upsert({
      where: { slug: post.slug },
      update: {
        title: post.title,
        categoryName: post.categoryName,
        excerpt: post.excerpt,
        content: post.content,
        coverImageUrl: post.coverImageUrl,
        isFeatured: post.isFeatured,
        isPublished: true,
        publishedAt: post.publishedAt,
      },
      create: {
        slug: post.slug,
        title: post.title,
        categoryName: post.categoryName,
        excerpt: post.excerpt,
        content: post.content,
        coverImageUrl: post.coverImageUrl,
        isFeatured: post.isFeatured,
        isPublished: true,
        publishedAt: post.publishedAt,
      },
    });
  }

  const [categoriesCount, productsCount, blogPostsCount] = await Promise.all([
    prisma.category.count(),
    prisma.product.count(),
    prisma.blogPost.count(),
  ]);

  return { categoriesCount, productsCount, blogPostsCount };
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const counts = await seedDatabase(prisma);
    console.log(
      `[seed] Seeded successfully: ${counts.categoriesCount} categories, ${counts.productsCount} products, ${counts.blogPostsCount} blog posts.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[seed] Failed:', err);
    process.exit(1);
  });
}
