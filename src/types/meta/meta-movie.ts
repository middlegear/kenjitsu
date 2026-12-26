import type { IBasePaginated, IResponse } from '../base.js';

export interface IMetaMovie {
  tmdbId: number;
  name: string;
  originalName: string;
  posterImage: string | null;
  backdrop: string | null;
  country?: string;
  type?: string;
  status?: string;
  language: string;
  runtime?: number;
  releaseDate: string;
  summary: string;
  genres: string;
  rating: string;
}

export interface IMovieInfo extends IMetaMovie {
  artWorks: IMetaMovieArtworks;
}

export interface IMetaTVInfo extends IMovieInfo {
  lastAired: string;
  totalSeasons: number;
  latestEpisode: {
    episodeId: string;
    title: string;
    episodeNumber: number;
    episodeType: string;
    season: number;
    summary: string;
    rating: number;
    airDate: string;
  } | null;
  status: string;
  episodes: number;
  nextEpisode: {
    episodeId: number;
    title: string;
    episodeType: string;
    episodeNumber: number;
    season: number;
    summary: string;
    rating: number;
    airDate: string;
  } | null;
  seasons: IMetaMovieSeasons[];
}

export interface IMetaMovieSeasons {
  airDate: string;
  id: string;
  name: string;
  rating: string;
  totalEpisodes: number;
  summary: string;
  seasonNumber: string;
  posterImage: string | null;
}

export interface IArtWorks {
  height: number;
  width: number;
  small: string;
  medium: string;
  large: string;
  original: string;
}

export interface IMetaMovieArtworks {
  backdrop: IArtWorks[];
  logos: IArtWorks[];
  posterImages: IArtWorks[];
}

export interface IMetaMovieArtworksV2 {
  backdrop: {
    clean: IArtWorks[];
    titled: IArtWorks[];
  };
  logos: {
    en: IArtWorks[];
    other: IArtWorks[];
  };
  posterImages: {
    clean: IArtWorks[];
    titled: IArtWorks[];
  };
}

export interface IMetaMovieEpisodes {
  airDate: string | null;
  episodeType?: string | null;
  tmdbEpisodeId: number | null;
  title: string | null;
  summary: string | null;
  rating: number | null;
  seasonNumber: number | null;
  seasonEpisodeNumber: number | null;
  tmdbId?: number | null;
  runtime: string | null;
  images: string | null | any;
}

export interface IMetaMoviePaginated<T> extends IBasePaginated<T> {
  lastPage: number;
  totalResults: number;
}

export interface IMetaMovieInfoResponse<T> extends IResponse<T> {
  images: IMetaMovieArtworks | null;
}
