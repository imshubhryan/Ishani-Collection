import type mongoose from "mongoose";
import { ContentPage, type IContentPage, type IContentSection } from "../models/contentPage.model";

export interface ContentPageCreateInput {
  slug: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  body: string;
  sections?: IContentSection[];
  displayOrder?: number;
  isPublished: boolean;
  publishedAt?: Date | null;
  createdBy?: mongoose.Types.ObjectId | null;
  updatedBy?: mongoose.Types.ObjectId | null;
}

export interface ContentPageUpdateInput {
  title?: string;
  metaTitle?: string;
  metaDescription?: string;
  body?: string;
  sections?: IContentSection[];
  displayOrder?: number;
  isPublished?: boolean;
  publishedAt?: Date | null;
  updatedBy?: mongoose.Types.ObjectId | null;
}

export const contentPageDao = {
  findAll(): Promise<IContentPage[]> {
    return ContentPage.find().sort({ displayOrder: 1, slug: 1 }).exec();
  },

  findById(id: string): Promise<IContentPage | null> {
    return ContentPage.findById(id).exec();
  },

  findBySlug(slug: string): Promise<IContentPage | null> {
    return ContentPage.findOne({ slug: slug.toLowerCase() }).exec();
  },

  findPublishedBySlug(slug: string): Promise<IContentPage | null> {
    return ContentPage.findOne({ slug: slug.toLowerCase(), isPublished: true })
      .select("slug title metaTitle metaDescription body sections displayOrder publishedAt updatedAt -_id")
      .exec();
  },

  findAllPublished(): Promise<IContentPage[]> {
    return ContentPage.find({ isPublished: true })
      .sort({ displayOrder: 1, slug: 1 })
      .select("slug title metaTitle metaDescription displayOrder publishedAt updatedAt -_id")
      .exec();
  },

  create(data: ContentPageCreateInput): Promise<IContentPage> {
    return ContentPage.create(data);
  },

  updateById(id: string, update: ContentPageUpdateInput): Promise<IContentPage | null> {
    return ContentPage.findByIdAndUpdate(id, { $set: update }, { new: true }).exec();
  },

  deleteById(id: string): Promise<IContentPage | null> {
    return ContentPage.findByIdAndDelete(id).exec();
  },
};
