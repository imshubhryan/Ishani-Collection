import { Faq, type FaqCategory, type IFaq } from "../models/faq.model";

export const faqDao = {
  findAll(): Promise<IFaq[]> {
    return Faq.find().sort({ order: 1, createdAt: 1 }).exec();
  },

  findActive(): Promise<IFaq[]> {
    return Faq.find({ isActive: true })
      .sort({ order: 1, createdAt: 1 })
      .select("question answer category order -_id")
      .exec();
  },

  findById(id: string): Promise<IFaq | null> {
    return Faq.findById(id).exec();
  },

  create(data: {
    question: string;
    answer: string;
    category?: FaqCategory;
    order: number;
    isActive: boolean;
  }): Promise<IFaq> {
    return Faq.create(data);
  },

  updateById(
    id: string,
    update: Partial<{
      question: string;
      answer: string;
      category: FaqCategory;
      order: number;
      isActive: boolean;
    }>
  ): Promise<IFaq | null> {
    return Faq.findByIdAndUpdate(id, { $set: update }, { new: true }).exec();
  },

  deleteById(id: string): Promise<IFaq | null> {
    return Faq.findByIdAndDelete(id).exec();
  },

  async reorder(items: Array<{ id: string; order: number }>): Promise<void> {
    if (items.length === 0) return;
    await Faq.bulkWrite(
      items.map((item) => ({
        updateOne: {
          filter: { _id: item.id },
          update: { $set: { order: item.order } },
        },
      }))
    );
  },
};
