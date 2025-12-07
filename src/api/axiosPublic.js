import axios from "axios";

export const axiosPublic = axios.create({
  // baseURL: 'https://bvb-webapp.com/api2',
  baseURL: process.env.NEXT_PUBLIC_BACKEND_URL,
  headers: {
    "Content-Type": "multipart/form-data",
  },
});