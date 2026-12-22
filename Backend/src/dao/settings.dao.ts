import { Settings, type ISettings, type ISocialLinks } from "../models/settings.model";

export interface SettingsUpdateData {
  storeName: string;
  supportEmail: string;
  whatsappNumber: string;
  supportHours: string;
  shippingProvider?: string;
  baseCourierCostPaise?: number;
  shippingFlatRatePaise: number;
  freeShippingAbovePaise: number;
  platformFeePaise?: number;
  gstNumber: string;
  lowStockThreshold: number;
  socialLinks: ISocialLinks;
}

export const settingsDao = {
  async getOrCreate(): Promise<ISettings> {
    const existing = await Settings.findOne().exec();
    if (existing) {
      return existing;
    }
    return Settings.create({});
  },

  async findExisting(): Promise<ISettings | null> {
    return Settings.findOne().exec();
  },

  async upsert(data: SettingsUpdateData): Promise<ISettings> {
    const updated = await Settings.findOneAndUpdate(
      {},
      { $set: data },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).exec();
    return updated;
  },
};
