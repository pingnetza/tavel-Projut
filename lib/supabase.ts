
import "react-native-url-polyfill/auto";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = "https://ewxztvkmopicdyvhclmp.supabase.co";
const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV3eHp0dmttb3BpY2R5dmhjbG1wIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2ODgwODAsImV4cCI6MjExMTI2NDA4MH0.YCmkz9iUasfU3yE0rFDahoNvyn2GJnktJwLObUw3nwc";

export const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey,
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  }
);


