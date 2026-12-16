import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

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
      'Bộ sưu tập son kem lì, son tint nhung mịn và son dưỡng có màu tôn da châu Á.',
    imageUrl: '/images/categories/cat-lips.png',
    sortOrder: 1,
  },
  {
    slug: 'trang-diem-mat',
    name: 'Trang điểm mặt',
    description:
      'Phấn nước cushion mỏng nhẹ, má hồng kem đào và phấn phủ kiềm dầu tự nhiên cho lớp nền hằng ngày.',
    imageUrl: '/images/categories/cat-face.png',
    sortOrder: 2,
  },
  {
    slug: 'trang-diem-mat-eye',
    name: 'Trang điểm mắt',
    description:
      'Bảng phấn mắt 4 ô, chì kẻ mày, eyeliner siêu mảnh và mascara chuốt mi cong giữ nếp lâu trôi.',
    imageUrl: '/images/categories/cat-eyes.png',
    sortOrder: 3,
  },
  {
    slug: 'chong-nang-duong-da',
    name: 'Chống nắng & Dưỡng nền',
    description:
      'Kem chống nắng nâng tông, kem lót mịn lỗ chân lông, gel dưỡng chuẩn bị da và xịt khoá nền ẩm mượt.',
    imageUrl: '/images/categories/cat-skincare.jpg',
    sortOrder: 4,
  },
  {
    slug: 'tay-trang-lam-sach',
    name: 'Tẩy trang & Làm sạch',
    description:
      'Nước tẩy trang micellar dịu nhẹ, dầu tẩy trang mắt môi hai lớp, sữa rửa mặt cân bằng pH và bông cotton hữu cơ.',
    imageUrl: '/images/categories/cat-cleansing.jpg',
    sortOrder: 5,
  },
  {
    slug: 'dung-cu-trang-diem',
    name: 'Cọ & Dụng cụ trang điểm',
    description:
      'Bộ cọ trang điểm chuyên dụng, mút tán nền giọt nước, kẹp bấm mi cong tự nhiên và túi canvas đựng mỹ phẩm.',
    imageUrl: '/images/categories/cat-tools.jpg',
    sortOrder: 6,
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
      'Chất son kem lì mịn như bơ, che phủ rãnh môi tự nhiên và bền màu nhiều giờ.',
    description:
      'Son Kem Lì Peach Butter Matte Lip Cream mang đến hiệu ứng lì mềm mại không gây khô căng. Công thức giàu dầu hạt Jojoba và Vitamin E giúp đôi môi giữ được độ ẩm mịn suốt ngày dài.',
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
      'Kết cấu tint nhung nhẹ tênh với lớp stain giữ màu tươi tắn suốt cả ngày.',
    description:
      'Velvet Glow Tint kết hợp độ bám màu của son tint và độ mềm mượt của son nhung, giúp gương mặt bừng sáng chỉ với một lớp mỏng nhẹ.',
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
      'Son dưỡng tan chảy trên môi với sắc hồng cam nhẹ nhàng và hương đào ngọt dịu.',
    description:
      'Sản phẩm 2 trong 1 vừa dưỡng ẩm chuyên sâu nhờ bơ hạt mỡ và sáp ong, vừa mang lại sắc môi tươi tắn tự nhiên cho những ngày trang điểm tối giản.',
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
      'Hiệu ứng môi căng bóng như phủ mật ong, không bết dính và có ánh nhũ mịn.',
    description:
      'Butter Dew Lip Gloss tạo lớp màng bóng trong trẻo giúp đôi môi trông đầy đặn hơn. Có thể dùng riêng hoặc phủ lên trên son kem lì để biến hóa phong cách.',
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
      'Đầu chì mềm mịn giúp định hình viền môi đầy đặn và tán mờ chuẩn phong cách Hàn.',
    description:
      'Blur Lip Crayon có đầu bút vừa vặn giúp vẽ viền môi sắc nét hoặc tán toàn môi nhanh chóng trong 10 giây.',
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
      'Lớp nền bán lì mỏng mịn, che phủ tự nhiên lỗ chân lông và bền màu suốt 8 giờ.',
    description:
      'Phấn nước thiết kế riêng cho khí hậu nhiệt đới nóng ẩm, cân bằng giữa độ kiềm dầu vùng chữ T và độ ẩm mịn ở hai bên má.',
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
      'Má hồng dạng lỏng mịn mượt, dễ tán bằng tay cho đôi gò má ửng hồng tự nhiên.',
    description:
      'Chỉ cần 1–2 chấm nhỏ, Peach Soufflé Liquid Blush nhanh chóng hòa quyện vào lớp nền mà không làm xê dịch kem nền bên dưới.',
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
      'Hạt phấn siêu mịn trong suốt giúp khóa chặt lớp nền và làm mờ lỗ chân lông tức thì.',
    description:
      'Silk Blur Setting Powder hấp thụ dầu thừa nhẹ nhàng mà không làm mốc nền hay trắng bệch dưới ánh đèn flash.',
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
      'Độ che phủ cao cho quầng thâm và nốt mụn nhỏ nhưng vẫn giữ bề mặt mịn mượt.',
    description:
      'Kết cấu kem dẻo dễ tán không đọng vào nếp nhăn dưới mắt, giúp vùng da khuyết điểm đồng đều màu sắc với lớp nền.',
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
      'Thanh bắt sáng dạng sáp ánh ngọc trai sâm-panh cho hiệu ứng da căng bóng tự nhiên.',
    description:
      'Không chứa hạt nhũ to thô ráp, Butter Glow Highlighter Balm tan nhẹ trên gò má, sống mũi và xương quai xanh tạo ánh sáng dịu mắt.',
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
      '4 ô màu phối hợp hài hòa giữa lì mịn và nhũ ngọc trai cho đôi mắt ấm áp.',
    description:
      'Bảng mắt 4 ô được phối màu tinh gọn gồm 2 ô lì trung tính, 1 ô chuyển màu đào đất và 1 ô nhũ lấp lánh dễ dùng hằng ngày.',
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
      'Đầu chì gel 2mm lướt êm trên mí mắt, chống lem trôi với nước và dầu thừa.',
    description:
      'Slim Gel Eyeliner giúp đi đường viền sát chân mi tự nhiên hoặc kéo đuôi mắt thanh thoát mà không bị rít da mí.',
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
      'Đầu chải cong ôm sát hàng mi, giúp mi tơi dài và giữ độ cong tự nhiên suốt nhiều giờ.',
    description:
      'Công thức sợi tơ mảnh nhẹ giúp hàng mi dày tơi tự nhiên không vón cục, dễ dàng làm sạch với nước tẩy trang chuyên dụng cho mắt môi.',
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
      'Đầu chì vát tam giác dễ phác dáng mày kèm đầu cọ xoắn tán đều sợi tự nhiên.',
    description:
      'Duo Brow Pencil có độ cứng vừa phải giúp phẩy sợi tự nhiên mà không bị bết màu, phù hợp cho cả người mới bắt đầu.',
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
      'Nhũ mắt dạng lỏng gốc nước dễ chịu, bám chắc vào bầu mắt và bọng mắt dưới.',
    description:
      'Kết hợp ánh nhũ mịn và hạt kim tuyến đa sắc cỡ nhỏ giúp đôi mắt bắt sáng tinh tế cho các buổi dạo phố hoặc tiệc tối.',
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

  // === 4. CHỐNG NẮNG & DƯỠNG NỀN (5 products) ===
  {
    categorySlug: 'chong-nang-duong-da',
    slug: 'kem-chong-nang-nang-tong-peach-tone-up',
    sku: 'LMN-SKIN-001',
    name: 'Kem Chống Nắng Nâng Tông Peach Tone-Up SPF50+',
    shortDescription:
      'Chống nắng phổ rộng SPF50+ PA++++ nâng tông hồng đào nhẹ nhàng, không vệt trắng.',
    description:
      'Kem chống nắng vật lý lai hóa học với màng lọc UV bền vững, đồng thời nâng tông da tươi tắn tự nhiên như lớp kem lót mỏng nhẹ cho ngày bận rộn.',
    thumbnailUrl: '/images/products/sunscreen-tone-up.jpg',
    price: 329000,
    compareAtPrice: 380000,
    ingredients:
      'Water, Zinc Oxide, Ethylhexyl Methoxycinnamate, Niacinamide, Prunus Persica Fruit Extract, Hyaluronic Acid.',
    benefits: 'Bảo vệ da trước tia UVA/UVB, nâng tông sáng hồng tự nhiên, thấm nhanh không bết rít.',
    volume: '50ml',
    packaging: 'Tuýp nhựa mềm đầu nhỏ giọt màu hồng đào tối giản.',
    usageGuide: 'Thoa đủ 2 đốt ngón tay lên mặt và cổ trước khi ra nắng 15 phút, dặm lại sau mỗi 3–4 giờ.',
    storageGuide: 'Đậy nắp kín sau khi dùng, tránh ánh nắng trực tiếp và nhiệt độ cao.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 30,
    isFeatured: true,
    isNew: true,
    variants: [],
  },
  {
    categorySlug: 'chong-nang-duong-da',
    slug: 'kem-lot-min-lo-chan-long-pore-blur',
    sku: 'LMN-SKIN-002',
    name: 'Kem Lót Mịn Lỗ Chân Lông Pore Blur Primer',
    shortDescription:
      'Làm mịn bề mặt da và thu nhỏ cảm giác lỗ chân lông tức thì trước khi đánh cushion.',
    description:
      'Pore Blur Primer tạo lớp màng lụa mỏng giúp phấn nền bám chặt hơn, hạn chế đọng rãnh cười và giữ vùng chữ T ráo mịn suốt nhiều giờ.',
    thumbnailUrl: '/images/products/primer-pore-blur.jpg',
    price: 289000,
    compareAtPrice: 330000,
    ingredients: 'Cyclopentasiloxane, Dimethicone Crosspolymer, Silica, Tocopherol, Centella Asiatica Extract.',
    benefits: 'Làm mờ lỗ chân lông tự nhiên, giúp lớp nền bền màu và mịn mượt.',
    volume: '30ml',
    packaging: 'Tuýp kem bơ đầu vòi thon gọn dễ kiểm soát lượng lấy.',
    usageGuide: 'Lấy một hạt đậu nhỏ thoa mỏng vùng chữ T và hai bên cánh mũi trước khi dặm cushion.',
    storageGuide: 'Bảo quản nơi thoáng mát, tránh ẩm.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 25,
    isFeatured: false,
    isNew: true,
    variants: [],
  },
  {
    categorySlug: 'chong-nang-duong-da',
    slug: 'xit-khoa-nen-cap-am-butter-dew-mist',
    sku: 'LMN-SKIN-003',
    name: 'Xịt Khoá Nền & Cấp Ẩm Butter Dew Mist',
    shortDescription:
      'Tia sương siêu mịn giúp cố định lớp trang điểm lâu trôi và cấp ẩm tức thì cho làn da.',
    description:
      'Butter Dew Mist kết hợp màng khóa nền thoáng khí cùng chiết xuất hoa cúc và Panthenol, giúp lớp phấn hòa quyện vào da tự nhiên không mốc phấn.',
    thumbnailUrl: '/images/products/setting-mist-dew.jpg',
    price: 259000,
    compareAtPrice: null,
    ingredients: 'Water, Butylene Glycol, Panthenol, Chamomilla Recutita Extract, PVP, Glycerin.',
    benefits: 'Giữ lớp makeup bền màu đến 10 giờ, giảm cảm giác khô mốc do ngồi điều hòa.',
    volume: '80ml',
    packaging: 'Chai xịt phun sương áp lực mịn tông vàng bơ.',
    usageGuide: 'Lắc nhẹ, giữ cách mặt 20cm và xịt đều theo hình chữ X và T sau khi hoàn tất trang điểm.',
    storageGuide: 'Để nơi khô ráo, tránh nguồn nhiệt.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 28,
    isFeatured: false,
    isNew: true,
    variants: [],
  },
  {
    categorySlug: 'chong-nang-duong-da',
    slug: 'mat-na-ngu-moi-mat-ong-dao',
    sku: 'LMN-SKIN-004',
    name: 'Mặt Nạ Ngủ Môi Mật Ong Đào',
    shortDescription:
      'Ủ ẩm chuyên sâu qua đêm giúp làm mềm tế bào chết và phục hồi đôi môi căng mọng.',
    description:
      'Kết cấu sáp mật ong tan chảy ôm sát môi suốt đêm, bổ sung chiết xuất quả đào và bơ hạt mỡ giúp sáng hôm sau đôi môi mịn màng, lên màu son lì chuẩn đẹp.',
    thumbnailUrl: '/images/products/lip-sleeping-mask.jpg',
    price: 199000,
    compareAtPrice: 240000,
    ingredients: 'Diisostearyl Malate, Butyrospermum Parkii Butter, Mel Extract, Prunus Persica Extract, Tocopherol.',
    benefits: 'Giảm khô tróc môi nhanh chóng, nuôi dưỡng sắc môi hồng hào mềm mịn.',
    volume: '15g',
    packaging: 'Hũ thủy tinh mờ kèm muỗng silicone lấy sản phẩm vệ sinh.',
    usageGuide: 'Thoa một lớp dày lên môi trước khi ngủ; sáng hôm sau lau nhẹ bằng khăn ẩm.',
    storageGuide: 'Đậy nắp kín sau mỗi lần sử dụng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: false,
    variants: [
      {
        sku: 'LMN-SKIN-004-01',
        name: '01 Peach Honey (Đào Mật Ong)',
        colorHex: '#F5B8A6',
        imageUrl: '/images/products/lip-sleeping-mask.jpg',
        priceOverride: null,
        stockQuantity: 24,
      },
      {
        sku: 'LMN-SKIN-004-02',
        name: '02 Butter Vanilla (Vani Bơ)',
        colorHex: '#F5D78E',
        imageUrl: '/images/products/lip-sleeping-mask.jpg',
        priceOverride: null,
        stockQuantity: 20,
      },
    ],
  },
  {
    categorySlug: 'chong-nang-duong-da',
    slug: 'gel-duong-am-nen-mong-nhe-skin-prep',
    sku: 'LMN-SKIN-005',
    name: 'Gel Dưỡng Ẩm Nền Mỏng Nhẹ Skin Prep Gel',
    shortDescription:
      'Gel nước thẩm thấu nhanh cấp ẩm cân bằng, giúp lớp nền bám mướt không bị vón cục.',
    description:
      'Skin Prep Gel được tối ưu để dùng dưới lớp trang điểm, không chứa dầu nặng mặt, cung cấp Hyaluronic Acid đa phân tử giúp da căng mọng ngay tức thì.',
    thumbnailUrl: '/images/products/moisture-prep-gel.jpg',
    price: 319000,
    compareAtPrice: 360000,
    ingredients: 'Water, Glycerin, Sodium Hyaluronate, Panthenol, Centella Asiatica Extract, Allantoin.',
    benefits: 'Làm dịu da tức thì, hạn chế tình trạng cakey khi đánh cushion hoặc phấn phủ.',
    volume: '50ml',
    packaging: 'Hũ kem nắp gỗ phong cách tối giản.',
    usageGuide: 'Thoa đều một lớp mỏng lên da sạch và đợi 2 phút trước khi đánh kem chống nắng hoặc cushion.',
    storageGuide: 'Bảo quản nơi thoáng mát dưới 30°C.',
    origin: 'Việt Nam / Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 24,
    isFeatured: false,
    isNew: false,
    variants: [],
  },

  // === 5. TẨY TRANG & LÀM SẠCH (4 products) ===
  {
    categorySlug: 'tay-trang-lam-sach',
    slug: 'nuoc-tay-trang-diu-nhe-micellar-peach',
    sku: 'LMN-CLN-001',
    name: 'Nước Tẩy Trang Dịu Nhẹ Micellar Peach',
    shortDescription:
      'Làm sạch lớp trang điểm, kem chống nắng và bụi mịn hằng ngày mà không gây khô rát.',
    description:
      'Công nghệ hạt micelle siêu nhỏ cuốn trôi tạp chất nhẹ nhàng, bổ sung nước hoa hồng và chiết xuất đào dịu nhẹ phù hợp cả với làn da nhạy cảm.',
    thumbnailUrl: '/images/products/micellar-water-peach.jpg',
    price: 219000,
    compareAtPrice: 259000,
    ingredients: 'Water, Poloxamer 184, Glycerin, Prunus Persica Fruit Water, Panthenol, Disodium EDTA.',
    benefits: 'Không cồn khô, không cay mắt, giữ ẩm tự nhiên sau khi lau.',
    volume: '200ml / 400ml',
    packaging: 'Chai nhựa PET trong suốt nắp bật tiện lợi.',
    usageGuide: 'Thấm đẫm nước tẩy trang ra bông cotton, lau nhẹ theo chiều từ trong ra ngoài đến khi sạch.',
    storageGuide: 'Tránh ánh nắng trực tiếp, đóng chặt nắp sau khi dùng.',
    origin: 'Việt Nam (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: true,
    isNew: true,
    variants: [
      {
        sku: 'LMN-CLN-001-01',
        name: '200ml Tiêu Chuẩn',
        colorHex: '#F5B8A6',
        imageUrl: '/images/products/micellar-water-peach.jpg',
        priceOverride: null,
        stockQuantity: 30,
      },
      {
        sku: 'LMN-CLN-001-02',
        name: '400ml Tiết Kiệm',
        colorHex: '#E88B72',
        imageUrl: '/images/products/micellar-water-peach.jpg',
        priceOverride: 319000,
        stockQuantity: 20,
      },
    ],
  },
  {
    categorySlug: 'tay-trang-lam-sach',
    slug: 'dau-tay-trang-mat-moi-hai-lop-dual-phase',
    sku: 'LMN-CLN-002',
    name: 'Dầu Tẩy Trang Mắt Môi Hai Lớp Dual-Phase',
    shortDescription:
      'Hòa tan nhanh mascara chống nước, eyeliner gel và son kem lì lâu trôi chỉ trong 10 giây.',
    description:
      'Công thức 2 tầng dầu thực vật nhẹ và nước dưỡng dịu êm giúp làm sạch triệt để vùng mắt môi nhạy cảm mà không cần chà xát mạnh.',
    thumbnailUrl: '/images/products/eye-lip-remover.jpg',
    price: 229000,
    compareAtPrice: null,
    ingredients: 'Water, Cyclopentasiloxane, Isohexadecane, Simmondsia Chinensis Seed Oil, Panthenol.',
    benefits: 'Làm sạch gọn ghẽ lớp makeup waterproof, không gây nhờn rít hay mờ mắt.',
    volume: '120ml',
    packaging: 'Chai hai lớp màu đào kem có khóa nắp an toàn.',
    usageGuide: 'Lắc đều hai lớp trước khi dùng, thấm ra bông và áp lên mắt môi 5–10 giây rồi lau nhẹ.',
    storageGuide: 'Để nơi khô mát, tránh ánh nắng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 26,
    isFeatured: false,
    isNew: false,
    variants: [],
  },
  {
    categorySlug: 'tay-trang-lam-sach',
    slug: 'sua-rua-mat-bot-min-can-bang-ph',
    sku: 'LMN-CLN-003',
    name: 'Sữa Rửa Mặt Bọt Mịn Cân Bằng pH',
    shortDescription:
      'Độ pH 5.5 lý tưởng làm sạch sâu dịu nhẹ, giữ nguyên hàng rào ẩm tự nhiên của da.',
    description:
      'Sữa rửa mặt tạo bọt mịn xốp từ Amino Acid giúp loại bỏ bã nhờn và cặn tẩy trang mà không gây cảm giác căng kít sau khi rửa.',
    thumbnailUrl: '/images/products/gentle-cleanser-foam.jpg',
    price: 249000,
    compareAtPrice: 289000,
    ingredients: 'Water, Sodium Cocoyl Glycinate, Glycerin, Betaine, Centella Asiatica Extract, Citric Acid.',
    benefits: 'Làm sạch dịu nhẹ mỗi sáng tối, hỗ trợ cân bằng dầu ẩm cho mọi loại da.',
    volume: '120ml',
    packaging: 'Tuýp kem tối giản nắp bật chắc chắn.',
    usageGuide: 'Lấy lượng bằng hạt ngô, tạo bọt với nước ấm, massage nhẹ 30 giây rồi rửa sạch.',
    storageGuide: 'Bảo quản nơi khô ráo, tránh nước vào trong tuýp.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 32,
    isFeatured: false,
    isNew: true,
    variants: [],
  },
  {
    categorySlug: 'tay-trang-lam-sach',
    slug: 'bong-tay-trang-cotton-huu-co-3-lop',
    sku: 'LMN-CLN-004',
    name: 'Bông Tẩy Trang Cotton Hữu Cơ 3 Lớp',
    shortDescription:
      '100% sợi bông tự nhiên dập viền chắc chắn, mềm êm và không để lại xơ bông trên da.',
    description:
      'Hộp 120 miếng bông tẩy trang 3 lớp ép viền thông minh, tiết kiệm nước tẩy trang và toner tối đa mà vẫn giữ bề mặt mịn mượt dịu nhẹ.',
    thumbnailUrl: '/images/products/organic-cotton-pads.jpg',
    price: 149000,
    compareAtPrice: null,
    ingredients: '100% Bông Cotton Hữu Cơ chưa tẩy trắng công nghiệp.',
    benefits: 'Êm ái cho vùng da mắt nhạy cảm, dùng được cho cả tẩy trang và đắp lotion mask.',
    volume: '120 miếng / hộp',
    packaging: 'Hộp giấy kéo rút vệ sinh kèm túi zip bảo quản.',
    usageGuide: 'Thấm dung dịch tẩy trang hoặc nước hoa hồng vào bông và lau nhẹ nhàng trên da.',
    storageGuide: 'Giữ nơi khô ráo, tránh ẩm mốc.',
    origin: 'Việt Nam (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 45,
    isFeatured: false,
    isNew: false,
    variants: [],
  },

  // === 6. CỌ & DỤNG CỤ TRANG ĐIỂM (4 products) ===
  {
    categorySlug: 'dung-cu-trang-diem',
    slug: 'mut-tan-nen-giot-nuoc-mem-min',
    sku: 'LMN-TOOL-001',
    name: 'Mút Tán Nền Giọt Nước Mềm Mịn',
    shortDescription:
      'Chất mút không chứa latex siêu đàn hồi, nở to gấp rưỡi khi làm ẩm giúp tán nền tiệp da.',
    description:
      'Thiết kế giọt nước với đầu nhọn xử lý hốc mắt, cánh mũi và phần đáy tròn dặm nhanh vùng má cho lớp nền mỏng mịn tự nhiên.',
    thumbnailUrl: '/images/products/makeup-sponge-drop.jpg',
    price: 159000,
    compareAtPrice: 189000,
    ingredients: 'Hydrophilic Polyurethane (Latex-free).',
    benefits: 'Hút ít kem nền, tán đều không để lại vệt cọ.',
    volume: '1 bông mút + hộp bảo quản',
    packaging: 'Hộp trụ thông hơi giúp mút khô thoáng nhanh.',
    usageGuide: 'Làm ướt mút dưới vòi nước, vắt kiệt nước bằng khăn sạch trước khi dặm nền.',
    storageGuide: 'Vệ sinh sau mỗi 2–3 lần dùng và để khô tự nhiên nơi thoáng gió.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: true,
    variants: [
      {
        sku: 'LMN-TOOL-001-01',
        name: '01 Peach Soft (Hồng Đào)',
        colorHex: '#F5B8A6',
        imageUrl: '/images/products/makeup-sponge-drop.jpg',
        priceOverride: null,
        stockQuantity: 32,
      },
      {
        sku: 'LMN-TOOL-001-02',
        name: '02 Butter Cream (Vàng Bơ)',
        colorHex: '#F5D78E',
        imageUrl: '/images/products/makeup-sponge-drop.jpg',
        priceOverride: null,
        stockQuantity: 28,
      },
    ],
  },
  {
    categorySlug: 'dung-cu-trang-diem',
    slug: 'bo-5-co-trang-diem-peach-essential',
    sku: 'LMN-TOOL-002',
    name: 'Bộ 5 Cọ Trang Điểm Peach Essential',
    shortDescription:
      'Đầy đủ 5 cây cọ thiết yếu cho phấn phủ, má hồng, tán mắt, nhấn đuôi mắt và tô son.',
    description:
      'Sợi lông tổng hợp thế hệ mới mềm mượt như nhung, bắt phấn tốt mà không gây châm chích da, đi kèm ống da kem bơ tiện mang theo du lịch.',
    thumbnailUrl: '/images/products/brush-set-peach.jpg',
    price: 449000,
    compareAtPrice: 520000,
    ingredients: 'Sợi tổng hợp Vegan Microfiber, cán gỗ sơn nhám, ống nối hợp kim nhôm.',
    benefits: 'Đáp ứng trọn vẹn chu trình trang điểm hằng ngày chỉ trong một bộ gọn nhẹ.',
    volume: '5 cây cọ + ống đựng',
    packaging: 'Hộp giấy cứng sang trọng kèm túi vải bảo vệ.',
    usageGuide: 'Dùng cọ lớn cho phấn phủ/má hồng, các cọ đầu nhỏ cho bầu mắt và viền môi.',
    storageGuide: 'Giặt cọ định kỳ 1 lần/tuần bằng dung dịch dịu nhẹ và phơi nằm ngang.',
    origin: 'Trung Quốc / Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 18,
    isFeatured: true,
    isNew: true,
    variants: [],
  },
  {
    categorySlug: 'dung-cu-trang-diem',
    slug: 'kep-bam-mi-cong-tu-nhien-champagne',
    sku: 'LMN-TOOL-003',
    name: 'Kẹp Bấm Mi Cong Tự Nhiên Champagne',
    shortDescription:
      'Khung cong thiết kế vừa vặn dáng mắt châu Á, nâng mi cong đều mà không gãy gập.',
    description:
      'Kẹp bấm mi thép không gỉ mạ màu sâm-panh kèm 2 miếng đệm silicone đàn hồi giúp nâng mi nhẹ nhàng từ gốc đến ngọn.',
    thumbnailUrl: '/images/products/eyelash-curler.jpg',
    price: 189000,
    compareAtPrice: null,
    ingredients: 'Thép không gỉ mạ Champagne Gold, đệm Silicone y tế.',
    benefits: 'Không kẹp trúng da mí mắt, giữ độ cong tự nhiên trước khi chuốt mascara.',
    volume: '1 kẹp bấm mi + 2 đệm thay thế',
    packaging: 'Hộp giấy kraft tối giản.',
    usageGuide: 'Đặt sát chân mi khi mi sạch và khô, bấm nhẹ theo 3 nấc từ chân ra giữa và ngọn mi.',
    storageGuide: 'Lau sạch đệm cao su sau khi dùng và thay đệm mới sau mỗi 3 tháng.',
    origin: 'Hàn Quốc (Mẫu học tập)',
    hasVariants: false,
    stockQuantity: 28,
    isFeatured: false,
    isNew: false,
    variants: [],
  },
  {
    categorySlug: 'dung-cu-trang-diem',
    slug: 'tui-dung-my-pham-vai-canvas-butter',
    sku: 'LMN-TOOL-004',
    name: 'Túi Đựng Mỹ Phẩm Vải Canvas Butter',
    shortDescription:
      'Túi vải canvas dày dặn lót chống thấm nhẹ, đựng gọn cushion, son môi và bộ cọ.',
    description:
      'Túi mỹ phẩm dáng hộp chữ nhật rộng rãi với ngăn phụ bên trong giữ thỏi son và chì kẻ mày luôn ngăn nắp khi đi học, đi làm hoặc du lịch.',
    thumbnailUrl: '/images/products/canvas-pouch-butter.jpg',
    price: 239000,
    compareAtPrice: 279000,
    ingredients: 'Vải Canvas Cotton 100% dày dặn, lớp lót Polyester chống thấm nhẹ.',
    benefits: 'Dễ giặt sạch, khóa kéo kim loại trơn mượt, form túi đứng gọn đẹp.',
    volume: '20cm x 12cm x 9cm',
    packaging: 'Túi dust-bag bảo quản đi kèm.',
    usageGuide: 'Sắp xếp mỹ phẩm hằng ngày vào các ngăn phân chia bên trong túi.',
    storageGuide: 'Giặt tay bằng nước lạnh nếu bị bẩn, phơi râm mát.',
    origin: 'Việt Nam (Mẫu học tập)',
    hasVariants: true,
    stockQuantity: null,
    isFeatured: false,
    isNew: false,
    variants: [
      {
        sku: 'LMN-TOOL-004-01',
        name: '01 Butter Cream (Kem Bơ)',
        colorHex: '#F5D78E',
        imageUrl: '/images/products/canvas-pouch-butter.jpg',
        priceOverride: null,
        stockQuantity: 22,
      },
      {
        sku: 'LMN-TOOL-004-02',
        name: '02 Terracotta Canvas (Đất Nung)',
        colorHex: '#C98064',
        imageUrl: '/images/products/canvas-pouch-butter.jpg',
        priceOverride: null,
        stockQuantity: 18,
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
      'Lựa chọn màu son phù hợp với sắc độ da giúp tổng thể gương mặt trở nên hài hòa và tràn đầy sức sống. Với làn da tông ấm phổ biến ở châu Á, các sắc son cam san hô (Coral Sugar) hay đất nung ánh hồng (Terracotta Rose) mang lại vẻ rạng rỡ mà không kén trang phục.\n\nMẹo nhỏ từ LEMONADE: Hãy dưỡng ẩm môi trước 5 phút bằng son dưỡng mật ong, thấm nhẹ lớp dầu thừa rồi tán một lớp son kem mỏng ở lòng môi. Nếu muốn tham dự buổi hẹn tối, bạn có thể chồng thêm một lớp son bóng trong trẻo ở giữa môi để tăng hiệu ứng căng mọng.',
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
      'Trong thời tiết nóng ẩm, lớp nền dày dễ gây nặng mặt và nhanh xuống tông vào buổi chiều. Thay vì thoa nhiều lớp kem đặc, bạn hãy ưu tiên làm sạch dịu nhẹ, cấp ẩm vừa đủ và để kem dưỡng thấm hoàn toàn khoảng 3 phút trước khi đánh nền.\n\nKhi sử dụng cushion, hãy lấy một lượng phấn vừa đủ lên bông mút, dặm bớt ở nắp hộp rồi tán đều từ vùng trung tâm gò má ra ngoài. Cuối cùng, dùng phấn phủ kiềm dầu siêu mịn dặm nhẹ ở vùng cánh mũi và trán để lớp trang điểm bền đẹp tự nhiên.',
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
      'Trang điểm hằng ngày không cần quá cầu kỳ nhiều bước. Triết lý "A little glow, a lot of you" hướng đến việc tôn lên đường nét sẵn có của bạn một cách nhanh gọn và thoải mái nhất.\n\n1. Dặm một lớp cushion mỏng đều màu da.\n2. Phẩy nhẹ chì kẻ mày hai đầu và chải đều bằng đầu spoolie.\n3. Chấm má hồng kem đào lên gò má và tán nhẹ cả lên sống mũi để tạo nét tươi tắn.\n4. Hoàn thiện bằng một lớp son tint nhung nhẹ môi.',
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
      'Bông phấn cushion và cọ trang điểm tiếp xúc trực tiếp với da mỗi ngày nên cần được làm sạch định kỳ 1–2 lần mỗi tuần bằng dung dịch dịu nhẹ và phơi khô tự nhiên ở nơi thoáng gió.\n\nNgoài ra, hãy đậy chặt nắp khay bên trong của hộp phấn nước, tránh để son và cushion gần cửa sổ có nắng gắt hoặc trong cốp xe nhiệt độ cao để bảo toàn kết cấu sản phẩm.',
    coverImageUrl: '/images/blog/blog-4.png',
    isFeatured: false,
    publishedAt: new Date('2026-12-12T08:00:00.000Z'),
  },
];

export async function seedDatabase(prisma: PrismaClient): Promise<{
  categoriesCount: number;
  productsCount: number;
  blogPostsCount: number;
  usersCount: number;
}> {
  const categoryMap = new Map<string, string>();

  for (const cat of CATEGORIES) {
    const upserted = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {},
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
      update: {},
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

    const existingImagesCount = await prisma.productImage.count({
      where: { productId: upsertedProduct.id },
    });
    if (existingImagesCount === 0) {
      await prisma.productImage.create({
        data: {
          productId: upsertedProduct.id,
          imageUrl: prod.thumbnailUrl,
          altText: `${prod.name} - Ảnh chính`,
          sortOrder: 0,
        },
      });
    }

    for (const variant of prod.variants) {
      await prisma.productVariant.upsert({
        where: { sku: variant.sku },
        update: {},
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
      update: {},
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

  // Idempotent seed for Admin & Demo Customer (never overwrites existing passwords/roles/status)
  const adminEmail = (process.env.ADMIN_SEED_EMAIL?.trim().toLowerCase() || 'admin-demo@lemonade.local');
  const adminRawPassword = process.env.ADMIN_SEED_PASSWORD || 'AdminDemo@2026!';
  const existingAdmin = await prisma.user.findUnique({
    where: { email: adminEmail },
    select: { id: true },
  });
  if (!existingAdmin) {
    const adminPasswordHash = await bcrypt.hash(adminRawPassword, 10);
    await prisma.user.upsert({
      where: { email: adminEmail },
      update: {},
      create: {
        email: adminEmail,
        passwordHash: adminPasswordHash,
        fullName: 'LEMONADE Admin',
        role: 'ADMIN',
        tokenVersion: 1,
        isActive: true,
      },
    });
  }

  const demoCustomerEmail = 'customer-demo@lemonade.local';
  const existingCustomer = await prisma.user.findUnique({
    where: { email: demoCustomerEmail },
    select: { id: true },
  });
  if (!existingCustomer) {
    const customerPasswordHash = await bcrypt.hash('CustomerDemo@2026!', 10);
    await prisma.user.upsert({
      where: { email: demoCustomerEmail },
      update: {},
      create: {
        email: demoCustomerEmail,
        passwordHash: customerPasswordHash,
        fullName: 'Nguyễn Minh Thư',
        phoneNormalized: '0912345678',
        role: 'CUSTOMER',
        tokenVersion: 1,
        isActive: true,
      },
    });
  }

  const now = new Date();
  const nextYear = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const SAMPLE_COUPONS = [
    {
      code: 'WELCOME10',
      name: 'Ưu đãi Chào Thành Viên Mới 10%',
      description: 'Giảm 10% (tối đa 60.000đ) cho đơn hàng đầu tiên từ 200.000đ dành cho thành viên mới.',
      discountType: 'PERCENT' as const,
      discountValue: 10,
      maxDiscountAmount: 60000,
      minOrderAmount: 200000,
      usageLimit: 500,
      perUserLimit: 1,
      isPublic: true,
      memberOnly: true,
      firstOrderOnly: true,
      isActive: true,
    },
    {
      code: 'GLOW50K',
      name: 'Giảm 50.000đ Mùa Nắng Đẹp',
      description: 'Giảm trực tiếp 50.000đ cho mọi đơn hàng từ 350.000đ (áp dụng cả Khách vãng lai & Thành viên).',
      discountType: 'FIXED' as const,
      discountValue: 50000,
      maxDiscountAmount: null,
      minOrderAmount: 350000,
      usageLimit: 500,
      perUserLimit: 3,
      isPublic: true,
      memberOnly: false,
      firstOrderOnly: false,
      isActive: true,
    },
    {
      code: 'FREESHIP30',
      name: 'Hỗ Trợ Phí Vận Chuyển 30.000đ',
      description: 'Miễn phí vận chuyển lên đến 30.000đ cho đơn hàng từ 150.000đ trở lên.',
      discountType: 'SHIPPING' as const,
      discountValue: 30000,
      maxDiscountAmount: null,
      minOrderAmount: 150000,
      usageLimit: 500,
      perUserLimit: 5,
      isPublic: true,
      memberOnly: false,
      firstOrderOnly: false,
      isActive: true,
    },
    {
      code: 'LEMONVIP15',
      name: 'Đặc Quyền Thành Viên 15%',
      description: 'Giảm 15% (tối đa 90.000đ) cho thành viên đăng nhập với đơn từ 500.000đ.',
      discountType: 'PERCENT' as const,
      discountValue: 15,
      maxDiscountAmount: 90000,
      minOrderAmount: 500000,
      usageLimit: 300,
      perUserLimit: 2,
      isPublic: true,
      memberOnly: true,
      firstOrderOnly: false,
      isActive: true,
    },
  ];

  for (const coupon of SAMPLE_COUPONS) {
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      update: {},
      create: {
        ...coupon,
        startsAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        expiresAt: nextYear,
      },
    });
  }

  // Idempotent complementary product recommendation pairs (BR-REC-01..12)
  const REC_PAIRS: Array<[string, string[]]> = [
    ['son-kem-li-peach-butter-matte', ['ma-hong-kem-peach-souffle', 'dau-tay-trang-mat-moi-hai-lop-dual-phase']],
    ['phan-nuoc-lemonade-matte-glow-cushion', ['mut-tan-nen-giot-nuoc-mem-min', 'xit-khoa-nen-cap-am-butter-dew-mist']],
    ['mascara-giu-nep-mi-curl-fix', ['kep-bam-mi-cong-tu-nhien-champagne', 'dau-tay-trang-mat-moi-hai-lop-dual-phase']],
    ['kem-chong-nang-nang-tong-peach-spf50', ['kem-lot-min-lo-chan-long-pore-blur', 'nuoc-tay-trang-diu-nhe-micellar-peach']],
  ];

  for (const [srcSlug, targetSlugs] of REC_PAIRS) {
    const srcProd = await prisma.product.findUnique({ where: { slug: srcSlug }, select: { id: true } });
    if (!srcProd) continue;
    const targets = await prisma.product.findMany({
      where: { slug: { in: targetSlugs } },
      select: { id: true, slug: true },
    });
    const targetBySlug = new Map(targets.map((t) => [t.slug, t.id]));
    for (let idx = 0; idx < targetSlugs.length; idx += 1) {
      const tSlug = targetSlugs[idx];
      if (!tSlug) continue;
      const targetId = targetBySlug.get(tSlug);
      if (!targetId || targetId === srcProd.id) continue;
      await prisma.productRecommendation.upsert({
        where: {
          productId_recommendedProductId: {
            productId: srcProd.id,
            recommendedProductId: targetId,
          },
        },
        update: {},
        create: {
          productId: srcProd.id,
          recommendedProductId: targetId,
          recommendationType: 'COMPLEMENTARY',
          sortOrder: idx + 1,
          isActive: true,
        },
      });
    }
  }

  // Idempotent seed for 8 Hybrid Chat FAQ topics & 4 Admin Quick Replies (V4.1 LEMONADE. Care)
  const SEED_FAQS = [
    {
      topicKey: 'product-advice',
      question: 'Tư vấn lựa chọn sản phẩm phù hợp',
      answer:
        'Nếu bạn mới bắt đầu trang điểm tự nhiên hằng ngày, có thể thử Phấn Nước Cushion, Má Hồng Kem Đào và Son Kem Lì Peach Butter. Mời bạn khám phá danh mục sản phẩm để chọn tông màu phù hợp.',
      suggestedRoute: '/products',
      sortOrder: 1,
    },
    {
      topicKey: 'how-to-order',
      question: 'Hướng dẫn mua hàng không cần đăng ký',
      answer:
        'Bạn có thể thêm sản phẩm vào giỏ hoặc bấm "Mua ngay" và đặt hàng trực tiếp bằng Họ tên, SĐT và địa chỉ nhận hàng (hỗ trợ cả Khách vãng lai và Thành viên).',
      suggestedRoute: '/cart',
      sortOrder: 2,
    },
    {
      topicKey: 'promotions',
      question: 'Chương trình ưu đãi & Voucher hiện có',
      answer:
        'LEMONADE. hiện có các mã ưu đãi như GLOW50K, FREESHIP30 và WELCOME10 (dành cho thành viên mới). Mỗi đơn hàng áp dụng tối đa 01 mã tại Giỏ hàng hoặc Thanh toán.',
      suggestedRoute: '/promotions',
      sortOrder: 3,
    },
    {
      topicKey: 'payment-methods',
      question: 'Phương thức thanh toán (COD & QR Sandbox)',
      answer:
        'Website hỗ trợ Thanh toán khi nhận hàng (COD) và Chuyển khoản QR Sandbox (môi trường thử nghiệm học tập — không thu tiền thật, thời gian giữ kho 15 phút).',
      suggestedRoute: '/policies/payment',
      sortOrder: 4,
    },
    {
      topicKey: 'shipping-policy',
      question: 'Phí vận chuyển & Chính sách giao hàng',
      answer:
        'Phí giao hàng tiêu chuẩn là 30.000đ trên toàn quốc và tự động Miễn phí vận chuyển (0đ) cho đơn từ 500.000đ trở lên.',
      suggestedRoute: '/policies/shipping',
      sortOrder: 5,
    },
    {
      topicKey: 'return-policy',
      question: 'Chính sách đổi trả sản phẩm',
      answer:
        'Khách hàng có thể kiểm tra sản phẩm khi nhận và yêu cầu đổi trả khi có lỗi bao bì, sai sản phẩm hoặc hư hỏng trong quá trình vận chuyển theo chính sách của LEMONADE.',
      suggestedRoute: '/policies/return',
      sortOrder: 6,
    },
    {
      topicKey: 'track-order',
      question: 'Hướng dẫn tra cứu tiến trình đơn hàng',
      answer:
        'Bạn có thể nhập Mã đơn hàng (VD: LMN-...) hoặc Số điện thoại đặt hàng tại trang Tra cứu đơn hàng để xem tiến trình xử lý chi tiết.',
      suggestedRoute: '/track-order',
      sortOrder: 7,
    },
    {
      topicKey: 'live-support',
      question: 'Gặp nhân viên hỗ trợ trực tiếp',
      answer:
        'Vui lòng chuyển sang tab "Chat với nhân viên" và gửi câu hỏi của bạn. Đội ngũ hỗ trợ LEMONADE. Care sẽ phản hồi ngay trong ca trực.',
      suggestedRoute: '/contact',
      sortOrder: 8,
    },
  ];

  for (const faq of SEED_FAQS) {
    await prisma.fAQItem.upsert({
      where: { topicKey: faq.topicKey },
      update: {},
      create: { ...faq, isActive: true },
    });
  }

  const existingQuickReplies = await prisma.quickReply.count();
  if (existingQuickReplies === 0) {
    await prisma.quickReply.createMany({
      data: [
        {
          title: 'Chào hỏi & Tiếp nhận',
          content:
            'Chào bạn! LEMONADE. Care đã tiếp nhận yêu cầu hỗ trợ của bạn. Bạn vui lòng cho mình biết mã đơn hàng hoặc sản phẩm đang quan tâm để mình hỗ trợ nhanh nhé.',
          sortOrder: 1,
        },
        {
          title: 'Hướng dẫn tra cứu đơn',
          content:
            'Bạn có thể theo dõi tiến trình xử lý đơn hàng mọi lúc tại /track-order bằng Mã đơn hàng và Số điện thoại đã đặt.',
          sortOrder: 2,
        },
        {
          title: 'Thông tin phí ship & Voucher',
          content:
            'Phí ship tiêu chuẩn là 30.000đ và miễn phí ship cho đơn từ 500.000đ. Bạn cũng có thể lấy mã ưu đãi tại /promotions.',
          sortOrder: 3,
        },
        {
          title: 'Lưu ý thanh toán Sandbox',
          content:
            'Cổng thanh toán QR trên website là môi trường thử nghiệm Sandbox (không trừ tiền thật). Nếu phiên 15 phút hết hạn, bạn có thể bấm Thử thanh toán lại trên trang đơn hàng.',
          sortOrder: 4,
        },
      ],
    });
  }

  const [categoriesCount, productsCount, blogPostsCount, usersCount] = await Promise.all([
    prisma.category.count(),
    prisma.product.count(),
    prisma.blogPost.count(),
    prisma.user.count(),
  ]);

  return { categoriesCount, productsCount, blogPostsCount, usersCount };
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const counts = await seedDatabase(prisma);
    console.log(
      `[seed] Seeded successfully: ${counts.categoriesCount} categories, ${counts.productsCount} products, ${counts.blogPostsCount} blog posts, ${counts.usersCount} users.`,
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
