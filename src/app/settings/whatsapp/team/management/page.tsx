'use client';
import {useAuth,useUser} from '@/firebase';
import {TeamView} from '../team-view';
export default function TeamManagementPage(){
 const {user,isUserLoading}=useUser(),auth=useAuth();
 return <TeamView user={user} isUserLoading={isUserLoading} auth={auth} section="management"/>;
}
