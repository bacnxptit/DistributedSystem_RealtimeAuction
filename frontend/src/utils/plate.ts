const PROVINCE_MAP: Record<string, string> = {
  '11': 'Cao Bằng',
  '12': 'Lạng Sơn',
  '14': 'Quảng Ninh',
  '15': 'Hải Phòng',
  '16': 'Hải Phòng',
  '17': 'Thái Bình',
  '18': 'Nam Định',
  '19': 'Phú Thọ',
  '20': 'Thái Nguyên',
  '21': 'Yên Bái',
  '22': 'Tuyên Quang',
  '23': 'Hà Giang',
  '24': 'Lào Cai',
  '25': 'Lai Châu',
  '26': 'Sơn La',
  '27': 'Điện Biên',
  '28': 'Hòa Bình',
  '29': 'Hà Nội',
  '30': 'Hà Nội',
  '31': 'Hà Nội',
  '32': 'Hà Nội',
  '33': 'Hà Nội',
  '34': 'Hải Dương',
  '35': 'Ninh Bình',
  '36': 'Thanh Hóa',
  '37': 'Nghệ An',
  '38': 'Hà Tĩnh',
  '40': 'Hà Nội',
  '43': 'Đà Nẵng',
  '47': 'Đắk Lắk',
  '48': 'Đắk Nông',
  '49': 'Lâm Đồng',
  '50': 'TP. Hồ Chí Minh',
  '51': 'TP. Hồ Chí Minh',
  '52': 'TP. Hồ Chí Minh',
  '53': 'TP. Hồ Chí Minh',
  '54': 'TP. Hồ Chí Minh',
  '59': 'TP. Hồ Chí Minh',
  '60': 'Đồng Nai',
  '61': 'Bình Dương',
  '62': 'Long An',
  '63': 'Tiền Giang',
  '64': 'Vĩnh Long',
  '65': 'Cần Thơ',
  '66': 'Đồng Tháp',
  '67': 'An Giang',
  '68': 'Kiên Giang',
  '69': 'Cà Mau',
  '70': 'Tây Ninh',
  '71': 'Bến Tre',
  '72': 'Bà Rịa - Vũng Tàu',
  '73': 'Quảng Bình',
  '74': 'Quảng Trị',
  '75': 'Thừa Thiên Huế',
  '76': 'Quảng Ngãi',
  '77': 'Bình Định',
  '78': 'Phú Yên',
  '79': 'Khánh Hòa',
  '80': 'Cơ quan TW',
  '81': 'Gia Lai',
  '82': 'Kon Tum',
  '83': 'Sóc Trăng',
  '84': 'Trà Vinh',
  '85': 'Ninh Thuận',
  '86': 'Bình Thuận',
  '88': 'Vĩnh Phúc',
  '89': 'Hưng Yên',
  '90': 'Hà Nam',
  '92': 'Quảng Nam',
  '93': 'Bình Phước',
  '94': 'Bạc Liêu',
  '95': 'Hậu Giang',
  '97': 'Bắc Kạn',
  '98': 'Bắc Giang',
  '99': 'Bắc Ninh',
};

export interface ParsedPlate {
  raw: string;
  formatted: string;
  prefix: string; // e.g. "30K"
  numberPart: string; // e.g. "888.88"
  province: string;
  tag: string;
  isPlate: boolean;
}

const PLATE_REGEX = /\b(\d{2}[A-Z]{1,2})[-\s]?(\d{3})[.\s]?(\d{2})\b/i;

function detectPlateTag(digits: string): string {
  if (/^(\d)\1{4}$/.test(digits)) return `Ngũ quý ${digits[0]}`;
  if (/(\d)\1{3}/.test(digits)) return 'Tứ quý';
  if (
    digits === '01234' ||
    digits === '12345' ||
    digits === '23456' ||
    digits === '34567' ||
    digits === '45678' ||
    digits === '56789'
  ) {
    return 'Sảnh tiến';
  }
  if (/^[68]+$/.test(digits) || digits.endsWith('6868') || digits.endsWith('8686')) {
    return 'Lộc phát';
  }
  if (digits.includes('7979') || digits.endsWith('799') || digits.endsWith('3979')) {
    return 'Thần tài';
  }
  if (/(\d)\1{2}$/.test(digits)) return 'Tam hoa';
  if (/^(\d)\1(\d)\2/.test(digits) || /(\d)(\d)\1\2$/.test(digits)) return 'Số gánh / Lặp';
  return 'Biển số đẹp';
}

export function parseLicensePlate(title: string): ParsedPlate {
  const match = title.toUpperCase().match(PLATE_REGEX);
  if (!match) {
    return {
      raw: title,
      formatted: title,
      prefix: '',
      numberPart: '',
      province: 'Khác',
      tag: 'Biển đấu giá',
      isPlate: false,
    };
  }

  const prefix = match[1];
  const part1 = match[2];
  const part2 = match[3];
  const digits = `${part1}${part2}`;
  const provinceCode = prefix.slice(0, 2);

  return {
    raw: title,
    formatted: `${prefix}-${part1}.${part2}`,
    prefix,
    numberPart: `${part1}.${part2}`,
    province: PROVINCE_MAP[provinceCode] || `Mã vùng ${provinceCode}`,
    tag: detectPlateTag(digits),
    isPlate: true,
  };
}

const SAMPLE_PREFIXES = ['30K', '30L', '51K', '51L', '43A', '15K', '65A', '79A', '60K', '61K'];
const SAMPLE_PATTERNS = [
  '888.88',
  '999.99',
  '686.86',
  '567.89',
  '797.99',
  '666.66',
  '777.77',
  '555.55',
  '868.68',
  '393.99',
  '222.22',
  '123.45',
];

export function randomDemoPlate(): { plate: string; province: string; tag: string } {
  const prefix = SAMPLE_PREFIXES[Math.floor(Math.random() * SAMPLE_PREFIXES.length)];
  const pattern = SAMPLE_PATTERNS[Math.floor(Math.random() * SAMPLE_PATTERNS.length)];
  const plate = `${prefix}-${pattern}`;
  const parsed = parseLicensePlate(plate);
  return {
    plate: parsed.formatted,
    province: parsed.province,
    tag: parsed.tag,
  };
}
