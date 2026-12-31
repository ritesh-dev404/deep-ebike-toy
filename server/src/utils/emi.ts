export interface EmiDetails {
  financeCompany: string;
  customerName?: string;
  customerPhone?: string;
  downPayment: number;
  remainingAmount: number;
  tenureMonths: number;
  monthlyEmi: number;
  referenceNumber?: string;
  emiStartDate?: string;
  interestOrFee?: number;
}

const EMI_TAG_REGEX = /\[EMI_DATA\]([\s\S]*?)\[\/EMI_DATA\]/;

export function serializeEmiNotesTag(emi: EmiDetails): string {
  return `[EMI_DATA]${JSON.stringify(emi)}[/EMI_DATA]`;
}

export function parseEmiFromNotes(notes?: string | null): EmiDetails | null {
  if (!notes) return null;
  const match = notes.match(EMI_TAG_REGEX);
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (!parsed || typeof parsed !== 'object' || !parsed.financeCompany) return null;
    return {
      financeCompany: String(parsed.financeCompany),
      customerName: parsed.customerName ? String(parsed.customerName) : undefined,
      customerPhone: parsed.customerPhone ? String(parsed.customerPhone) : undefined,
      downPayment: Number(parsed.downPayment) || 0,
      remainingAmount: Number(parsed.remainingAmount) || 0,
      tenureMonths: Number(parsed.tenureMonths) || 1,
      monthlyEmi: Number(parsed.monthlyEmi) || 0,
      referenceNumber: parsed.referenceNumber ? String(parsed.referenceNumber) : undefined,
      emiStartDate: parsed.emiStartDate ? String(parsed.emiStartDate) : undefined,
      interestOrFee: parsed.interestOrFee !== undefined ? Number(parsed.interestOrFee) || 0 : undefined,
    };
  } catch {
    return null;
  }
}
