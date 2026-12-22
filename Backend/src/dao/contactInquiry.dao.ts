import {
  ContactInquiry,
  type ContactInquiryStatus,
  type IContactInquiry,
} from "../models/contactInquiry.model";

export const contactInquiryDao = {
  create(data: {
    name: string;
    email: string;
    subject: string;
    message: string;
  }): Promise<IContactInquiry> {
    return ContactInquiry.create(data);
  },

  findById(id: string): Promise<IContactInquiry | null> {
    return ContactInquiry.findById(id).exec();
  },

  async findPaginated(params: {
    page: number;
    limit: number;
    status?: ContactInquiryStatus;
    search?: string;
  }): Promise<{ items: IContactInquiry[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (params.status) {
      filter.status = params.status;
    }
    if (params.search) {
      const escaped = params.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
        { subject: { $regex: escaped, $options: "i" } },
      ];
    }

    const skip = (params.page - 1) * params.limit;
    const [items, total] = await Promise.all([
      ContactInquiry.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(params.limit)
        .exec(),
      ContactInquiry.countDocuments(filter).exec(),
    ]);

    return { items, total };
  },

  updateStatusById(
    id: string,
    update: { status: ContactInquiryStatus; adminNotes?: string }
  ): Promise<IContactInquiry | null> {
    return ContactInquiry.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true }
    ).exec();
  },
};
